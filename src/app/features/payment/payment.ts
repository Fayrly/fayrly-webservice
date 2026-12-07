import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { catchError, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../core/api/auth.service';
import { EventService } from '../../core/api/event.service';
import { ApiError } from '../../core/models/api-error.model';
import { Event, TicketOrder } from '../../core/models/event.model';
import { errorMessage } from '../../core/util/errors';
import { formatLongDate, formatMoney, formatTimeRange } from '../../core/util/format';
import { downloadInvoicePdf } from '../../core/util/invoice-pdf';

const POLL_MS = 5000;
const SUCCESS_MODAL_MS = 3000;
const FINAL_STATUSES = ['paid', 'expired', 'failed', 'cancelled'];

const METHOD_LABELS: Record<string, string> = {
  bca_va: 'BCA Virtual Account',
  bni_va: 'BNI Virtual Account',
  bri_va: 'BRI Virtual Account',
  permata_va: 'Permata Virtual Account',
  mandiri_va: 'Mandiri',
  qris: 'QRIS',
  gopay: 'GoPay',
};

const METHOD_LOGOS: Record<string, string> = {
  bca_va: '/payments/bca.svg',
  bni_va: '/payments/bni.svg',
  bri_va: '/payments/bri.svg',
  permata_va: '/payments/permata.svg',
  mandiri_va: '/payments/mandiri.svg',
  qris: '/payments/qris.svg',
  gopay: '/payments/gopay.svg',
};

function formatWibDateTime(value: string): string {
  return (
    new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(value)) + ' WIB'
  );
}

@Component({
  selector: 'app-payment',
  imports: [RouterLink, LucideAngularModule],
  templateUrl: './payment.html',
  host: {
    '(document:keydown.escape)': 'closeSuccess()',
  },
})
export class PaymentPage {
  private readonly eventService = inject(EventService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly event = signal<Event | null>(null);
  protected readonly order = signal<TicketOrder | null>(null);
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly syncError = signal<string | null>(null);
  protected readonly syncing = signal(false);
  protected readonly copied = signal(false);
  readonly showSuccess = signal(false);

  private timer: ReturnType<typeof setInterval> | null = null;
  private successTimer: ReturnType<typeof setTimeout> | null = null;
  private syncInFlight = false;

  protected readonly isPaid = computed(() => this.order()?.status === 'paid');
  protected readonly isFinal = computed(() => {
    const status = this.order()?.status;
    return !!status && FINAL_STATUSES.includes(status);
  });
  protected readonly methodLabel = computed(() => {
    const method = this.order()?.payment_method ?? '';
    return METHOD_LABELS[method] ?? method;
  });
  protected readonly methodLogo = computed(() => {
    const method = this.order()?.payment_method ?? '';
    return METHOD_LOGOS[method] ?? '';
  });
  protected readonly isMandiri = computed(() => this.order()?.payment_method === 'mandiri_va');
  protected readonly expiresLabel = computed(() => {
    const value = this.order()?.expires_at;
    return value ? formatWibDateTime(value) : '';
  });
  protected readonly statusLabel = computed(() => {
    switch (this.order()?.status) {
      case 'paid':
        return 'Pembayaran berhasil';
      case 'expired':
        return 'Pembayaran kedaluwarsa';
      case 'failed':
        return 'Pembayaran gagal';
      case 'cancelled':
        return 'Pesanan dibatalkan';
      default:
        return 'Menunggu pembayaran';
    }
  });
  protected readonly dateLabel = computed(() => {
    const event = this.event();
    return event ? formatLongDate(event.starts_at) : '';
  });
  protected readonly timeLabel = computed(() => {
    const event = this.event();
    return event ? formatTimeRange(event.starts_at, event.ends_at) : '';
  });
  protected readonly formatMoney = formatMoney;
  protected readonly buyerName = computed(() => this.auth.user()?.name ?? 'Pembeli');
  protected readonly buyerEmail = computed(() => this.auth.user()?.email ?? '');
  protected readonly paidAtLabel = computed(() => {
    const value = this.order()?.updated_at;
    return value ? formatWibDateTime(value) : '';
  });
  protected readonly venueLabel = computed(() => {
    const event = this.event();
    if (!event) {
      return '';
    }
    return [event.venue_name, event.city].filter(Boolean).join(' · ');
  });
  protected readonly addressLabel = computed(() => {
    const event = this.event();
    if (!event) {
      return '';
    }
    return [event.venue_address, event.country].filter(Boolean).join(', ');
  });
  protected readonly subtotalLabel = computed(() => {
    const order = this.order();
    return order ? formatMoney(order.unit_price * order.quantity, order.currency) : '';
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.stopPolling();
      this.clearSuccessTimer();
    });

    if (!this.auth.isAuthenticated()) {
      this.router.navigate(['/masuk'], { queryParams: { returnUrl: this.router.url } });
      return;
    }

    this.route.paramMap
      .pipe(
        map((params) => ({
          slug: params.get('slug') ?? '',
          orderId: params.get('orderId') ?? '',
        })),
        distinctUntilChanged((a, b) => a.slug === b.slug && a.orderId === b.orderId),
        tap(() => this.reset()),
        switchMap(({ slug, orderId }) => {
          if (!slug || !orderId) {
            return of({ event: null, order: null, error: null, notFound: true });
          }
          return this.eventService.get(slug).pipe(
            switchMap((event) =>
              this.eventService.getOrder(event.id, orderId).pipe(
                map((order) => ({ event, order, error: null as unknown, notFound: false })),
              ),
            ),
            catchError((error: unknown) =>
              of({
                event: null,
                order: null,
                error,
                notFound: error instanceof ApiError && error.status === 404,
              }),
            ),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ event, order, error, notFound }) => {
        if (!event || !order) {
          this.loading.set(false);
          if (error instanceof ApiError && error.status === 401) {
            this.router.navigate(['/masuk'], { queryParams: { returnUrl: this.router.url } });
            return;
          }
          this.notFound.set(notFound);
          this.error.set(notFound ? null : errorMessage(error));
          return;
        }
        this.applyOrder(event, order);
      });
  }

  protected refresh(): void {
    const event = this.event();
    const order = this.order();
    if (!event || !order || this.isFinal() || this.syncInFlight) {
      return;
    }
    this.syncInFlight = true;
    this.syncing.set(true);
    this.syncError.set(null);
    this.eventService.syncOrder(event.id, order.id).subscribe({
      next: (updated) => {
        this.syncInFlight = false;
        this.syncing.set(false);
        this.order.set(updated);
        if (updated.status === 'paid') {
          this.openSuccess();
        }
        if (this.isFinal()) {
          this.stopPolling();
        }
      },
      error: (error: unknown) => {
        this.syncInFlight = false;
        this.syncing.set(false);
        this.syncError.set(errorMessage(error));
      },
    });
  }

  protected downloadInvoice(): void {
    const event = this.event();
    const order = this.order();
    if (!event || !order) {
      return;
    }
    const email = this.buyerEmail();
    void downloadInvoicePdf({
      invoiceNumber: order.invoice_number,
      statusLabel: order.status === 'paid' ? 'Lunas' : this.statusLabel(),
      paidAtLabel: this.paidAtLabel(),
      buyerName: this.buyerName(),
      buyerEmail: email,
      eventTitle: event.title,
      eventWhen: `${this.dateLabel()} · ${this.timeLabel()}`,
      eventVenue: this.venueLabel(),
      eventAddress: this.addressLabel(),
      ticketName: order.ticket_name,
      quantity: order.quantity,
      unitPrice: formatMoney(order.unit_price, order.currency),
      subtotal: this.subtotalLabel(),
      total: formatMoney(order.gross_amount, order.currency),
      methodLabel: this.methodLabel(),
      methodDetail: order.va_number ?? order.bill_key ?? '',
      note: `E-tiket akan dikirim${email ? ` ke ${email}` : ''} setelah pembayaran dikonfirmasi. Simpan invoice ini sebagai bukti pembayaran.`,
    });
  }

  protected copyToClipboard(value: string): void {
    navigator.clipboard
      ?.writeText(value)
      .then(() => {
        this.copied.set(true);
        setTimeout(() => this.copied.set(false), 2000);
      })
      .catch(() => undefined);
  }

  private applyOrder(event: Event, order: TicketOrder): void {
    this.event.set(event);
    this.order.set(order);
    this.loading.set(false);
    this.title.setTitle(`Pembayaran — ${event.title} — Fayrly`);
    if (order.status === 'paid') {
      this.openSuccess();
    }
    if (this.isFinal()) {
      this.stopPolling();
      return;
    }
    this.startPolling();
  }

  closeSuccess(): void {
    this.clearSuccessTimer();
    this.showSuccess.set(false);
  }

  private openSuccess(): void {
    this.showSuccess.set(true);
    this.clearSuccessTimer();
    this.successTimer = setTimeout(() => {
      this.successTimer = null;
      this.showSuccess.set(false);
    }, SUCCESS_MODAL_MS);
  }

  private clearSuccessTimer(): void {
    if (this.successTimer !== null) {
      clearTimeout(this.successTimer);
      this.successTimer = null;
    }
  }

  private startPolling(): void {
    this.stopPolling();
    this.timer = setInterval(() => this.refresh(), POLL_MS);
  }

  private stopPolling(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private reset(): void {
    this.stopPolling();
    this.loading.set(true);
    this.notFound.set(false);
    this.error.set(null);
    this.syncError.set(null);
    this.event.set(null);
    this.order.set(null);
    this.closeSuccess();
  }
}
