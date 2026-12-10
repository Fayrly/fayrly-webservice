import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { catchError, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../core/api/auth.service';
import { EventService } from '../../core/api/event.service';
import { ApiError } from '../../core/models/api-error.model';
import { Event, TicketAttendee, TicketType } from '../../core/models/event.model';
import { errorMessage } from '../../core/util/errors';
import { formatLongDate, formatMoney, formatTimeRange } from '../../core/util/format';

interface PaymentMethodOption {
  id: string;
  label: string;
  hint: string;
  logo: string;
}

interface PaymentGroup {
  title: string;
  methods: PaymentMethodOption[];
}

const MAX_QUANTITY = 10;

@Component({
  selector: 'app-checkout',
  imports: [RouterLink, LucideAngularModule],
  templateUrl: './checkout.html',
})
export class CheckoutPage {
  private readonly eventService = inject(EventService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly title = inject(Title);

  protected readonly event = signal<Event | null>(null);
  protected readonly tier = signal<TicketType | null>(null);
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly quantity = signal(1);
  protected readonly attendees = signal<TicketAttendee[]>([]);
  protected readonly method = signal('bca_va');
  protected readonly paying = signal(false);
  protected readonly payError = signal<string | null>(null);

  protected readonly groups: PaymentGroup[] = [
    {
      title: 'Transfer bank',
      methods: [
        {
          id: 'bca_va',
          label: 'BCA Virtual Account',
          hint: 'm-BCA atau ATM',
          logo: '/payments/bca.svg',
        },
        {
          id: 'bni_va',
          label: 'BNI Virtual Account',
          hint: 'BNI Mobile atau ATM',
          logo: '/payments/bni.svg',
        },
        {
          id: 'bri_va',
          label: 'BRI Virtual Account',
          hint: 'BRImo atau ATM',
          logo: '/payments/bri.svg',
        },
        {
          id: 'mandiri_va',
          label: 'Mandiri',
          hint: 'Livin\' atau ATM',
          logo: '/payments/mandiri.svg',
        },
        {
          id: 'permata_va',
          label: 'Permata Virtual Account',
          hint: 'PermataMobile atau ATM',
          logo: '/payments/permata.svg',
        },
      ],
    },
    {
      title: 'QRIS dan e-wallet',
      methods: [
        {
          id: 'qris',
          label: 'QRIS',
          hint: 'Scan dari aplikasi pembayaran apa pun',
          logo: '/payments/qris.svg',
        },
        {
          id: 'gopay',
          label: 'GoPay',
          hint: 'Bayar lewat aplikasi Gojek',
          logo: '/payments/gopay.svg',
        },
      ],
    },
  ];

  private orderKey: string | null = null;

  protected readonly isAuthenticated = this.auth.isAuthenticated;
  protected readonly formatMoney = formatMoney;

  protected readonly dateLabel = computed(() => {
    const value = this.event();
    return value ? formatLongDate(value.starts_at) : '';
  });
  protected readonly timeLabel = computed(() => {
    const value = this.event();
    return value ? formatTimeRange(value.starts_at, value.ends_at) : '';
  });
  protected readonly total = computed(() => {
    const tier = this.tier();
    return tier ? tier.price * this.quantity() : 0;
  });
  protected readonly attendeesValid = computed(() =>
    this.attendees().every(
      (attendee) =>
        attendee.name.trim() !== '' &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(attendee.email.trim()) &&
        /^\+?\d{8,15}$/.test(attendee.phone.replace(/[\s\-()]/g, '')),
    ),
  );
  protected readonly canPay = computed(() => {
    const value = this.event();
    const tier = this.tier();
    if (!value || !tier) {
      return false;
    }
    // Sales stop when the event ends, or at its start when no end time is set.
    const closeAt = value.ends_at ?? value.starts_at;
    const salesClosed = !!closeAt && new Date(closeAt).getTime() <= Date.now();
    return (
      (value.status === 'published' || value.status === 'ongoing') &&
      !salesClosed &&
      tier.active &&
      tier.available >= this.quantity()
    );
  });

  constructor() {
    if (!this.auth.isAuthenticated()) {
      this.router.navigate(['/masuk'], { queryParams: { returnUrl: this.router.url } });
      return;
    }

    this.route.paramMap
      .pipe(
        map((params) => ({
          slug: params.get('slug') ?? '',
          ticketTypeId: params.get('ticketTypeId') ?? '',
        })),
        distinctUntilChanged(
          (a, b) => a.slug === b.slug && a.ticketTypeId === b.ticketTypeId,
        ),
        tap(() => this.reset()),
        switchMap(({ slug, ticketTypeId }) => {
          if (!slug || !ticketTypeId) {
            return of({ event: null, types: [] as TicketType[], ticketTypeId, error: null });
          }
          return this.eventService.get(slug).pipe(
            switchMap((event) =>
              this.eventService
                .listTicketTypes(event.id)
                .pipe(map((types) => ({ event, types, ticketTypeId, error: null as unknown }))),
            ),
            catchError((error: unknown) =>
              of({ event: null, types: [] as TicketType[], ticketTypeId, error }),
            ),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ event, types, ticketTypeId, error }) => {
        if (!event) {
          this.loading.set(false);
          if (error instanceof ApiError && error.status === 404) {
            this.notFound.set(true);
            return;
          }
          this.error.set(errorMessage(error));
          return;
        }
        this.applySelection(event, types, ticketTypeId);
      });
  }

  protected onAttendeeInput(index: number, field: keyof TicketAttendee, event: InputEvent): void {
    const value = (event.target as HTMLInputElement).value;
    this.attendees.update((list) =>
      list.map((attendee, i) => (i === index ? { ...attendee, [field]: value } : attendee)),
    );
    this.payError.set(null);
  }

  protected selectMethod(id: string): void {
    if (id === this.method()) {
      return;
    }
    this.method.set(id);
    this.payError.set(null);
  }

  protected pay(): void {
    const value = this.event();
    const tier = this.tier();
    if (!value || !tier || !this.canPay() || !this.attendeesValid() || this.paying()) {
      return;
    }
    this.paying.set(true);
    this.payError.set(null);
    this.orderKey ??= crypto.randomUUID();
    this.eventService
      .createOrder(
        value.id,
        tier.id,
        this.quantity(),
        this.orderKey,
        this.method(),
        this.attendees().map((attendee) => ({
          name: attendee.name.trim(),
          email: attendee.email.trim(),
          phone: attendee.phone.trim(),
        })),
      )
      .subscribe({
        next: (order) => {
          this.paying.set(false);
          this.orderKey = null;
          this.router.navigate(['/events', value.slug, 'pembayaran', order.id]);
        },
        error: (error: unknown) => {
          this.paying.set(false);
          this.payError.set(errorMessage(error));
        },
      });
  }

  private applySelection(value: Event, types: TicketType[], ticketTypeId: string): void {
    const tier = types.find((type) => type.id === ticketTypeId) ?? null;
    const requested = Number(this.route.snapshot.queryParamMap.get('qty') ?? '1');
    const limit = Math.max(1, Math.min(MAX_QUANTITY, tier?.available ?? 1));
    this.quantity.set(Math.min(limit, Number.isFinite(requested) ? Math.max(1, requested) : 1));
    this.syncAttendees(this.quantity());
    this.event.set(value);
    this.tier.set(tier);
    this.loading.set(false);
    if (!tier) {
      this.notFound.set(true);
      return;
    }
    this.title.setTitle(`Konfirmasi pesanan — ${value.title} — Fayrly`);
  }

  private syncAttendees(count: number): void {
    this.attendees.update((list) =>
      Array.from({ length: count }, (_, i) => list[i] ?? { name: '', email: '', phone: '' }),
    );
  }

  private reset(): void {
    this.loading.set(true);
    this.attendees.set([]);
    this.notFound.set(false);
    this.error.set(null);
    this.payError.set(null);
    this.event.set(null);
    this.tier.set(null);
    this.orderKey = null;
  }
}
