import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { catchError, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { EventService } from '../../core/api/event.service';
import { ApiError } from '../../core/models/api-error.model';
import { TicketVerification } from '../../core/models/event.model';
import { errorMessage } from '../../core/util/errors';
import { formatLongDate, formatTimeRange } from '../../core/util/format';

function formatCheckedInAt(value: string): string {
  return (
    new Intl.DateTimeFormat('id-ID', {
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
  selector: 'app-ticket-verify',
  imports: [RouterLink, LucideAngularModule],
  templateUrl: './ticket-verify.html',
})
export class TicketVerifyPage {
  private readonly eventService = inject(EventService);
  private readonly route = inject(ActivatedRoute);
  private readonly title = inject(Title);

  protected readonly ticket = signal<TicketVerification | null>(null);
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly formatLongDate = formatLongDate;
  protected readonly formatTimeRange = formatTimeRange;
  protected readonly formatCheckedInAt = formatCheckedInAt;

  constructor() {
    this.route.paramMap
      .pipe(
        map((params) => params.get('token') ?? ''),
        distinctUntilChanged(),
        tap(() => {
          this.loading.set(true);
          this.notFound.set(false);
          this.error.set(null);
          this.ticket.set(null);
        }),
        switchMap((token) => {
          if (!token) {
            return of({ ticket: null, error: null as unknown, notFound: true });
          }
          return this.eventService.verifyTicket(token).pipe(
            map((ticket) => ({ ticket, error: null as unknown, notFound: false })),
            catchError((error: unknown) =>
              of({
                ticket: null,
                error,
                notFound: error instanceof ApiError && error.status === 404,
              }),
            ),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ ticket, error, notFound }) => {
        this.loading.set(false);
        this.notFound.set(notFound);
        if (ticket) {
          this.ticket.set(ticket);
          this.title.setTitle(`E-tiket ${ticket.attendee_name || ticket.ticket_name} — Fayrly`);
          return;
        }
        if (error && !notFound) {
          this.error.set(errorMessage(error));
        }
      });
  }
}
