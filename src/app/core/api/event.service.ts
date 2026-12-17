import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import {
  Event,
  EventArtist,
  EventListResponse,
  EventQuery,
  TicketAttendee,
  TicketOrder,
  TicketType,
  TicketVerification,
} from '../models/event.model';

@Injectable({ providedIn: 'root' })
export class EventService {
  private readonly http = inject(HttpClient);

  list(query: EventQuery = {}): Observable<EventListResponse> {
    let params = new HttpParams()
      .set('page', String(query.page ?? 1))
      .set('page_size', String(query.pageSize ?? 20));

    if (query.q?.trim()) {
      params = params.set('q', query.q.trim());
    }
    if (query.type) {
      params = params.set('type', query.type);
    }
    if (query.city?.trim()) {
      params = params.set('city', query.city.trim());
    }
    if (query.status) {
      params = params.set('status', query.status);
    }
    if (query.from) {
      params = params.set('from', query.from);
    }
    if (query.to) {
      params = params.set('to', query.to);
    }

    return this.http.get<EventListResponse>('/events', { params });
  }

  get(idOrSlug: string): Observable<Event> {
    return this.http
      .get<{ data: Event }>(`/events/${encodeURIComponent(idOrSlug)}`)
      .pipe(map((response) => response.data));
  }

  listArtists(idOrSlug: string): Observable<EventArtist[]> {
    return this.http
      .get<{ data: EventArtist[] }>(`/events/${encodeURIComponent(idOrSlug)}/artists`)
      .pipe(map((response) => response.data));
  }

  listTicketTypes(eventId: string): Observable<TicketType[]> {
    return this.http
      .get<{ data: TicketType[] }>(`/events/${encodeURIComponent(eventId)}/ticket-types`)
      .pipe(map((response) => response.data));
  }

  createOrder(
    eventId: string,
    ticketTypeId: string,
    quantity: number,
    idempotencyKey: string,
    paymentMethod: string,
    attendees: TicketAttendee[],
  ): Observable<TicketOrder> {
    return this.http
      .post<{ data: TicketOrder }>(
        `/events/${encodeURIComponent(eventId)}/orders`,
        { ticket_type_id: ticketTypeId, quantity, payment_method: paymentMethod, attendees },
        { headers: new HttpHeaders({ 'Idempotency-Key': idempotencyKey }) },
      )
      .pipe(map((response) => response.data));
  }

  verifyTicket(token: string): Observable<TicketVerification> {
    return this.http
      .get<{ data: TicketVerification }>(`/tickets/${encodeURIComponent(token)}`)
      .pipe(map((response) => response.data));
  }

  getOrder(eventId: string, orderId: string): Observable<TicketOrder> {
    return this.http
      .get<{ data: TicketOrder }>(
        `/events/${encodeURIComponent(eventId)}/orders/${encodeURIComponent(orderId)}`,
      )
      .pipe(map((response) => response.data));
  }

  syncOrder(eventId: string, orderId: string): Observable<TicketOrder> {
    return this.http
      .post<{ data: TicketOrder }>(
        `/events/${encodeURIComponent(eventId)}/orders/${encodeURIComponent(orderId)}/sync`,
        {},
      )
      .pipe(map((response) => response.data));
  }
}
