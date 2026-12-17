export type EventType = 'concert' | 'charity' | 'community';

export type EventStatus = 'draft' | 'published' | 'ongoing' | 'completed' | 'cancelled';

export interface Event {
  id: string;
  slug: string;
  title: string;
  description: string;
  type: EventType;
  status: EventStatus;
  venue_name: string;
  venue_address: string;
  city: string;
  country: string;
  starts_at: string;
  ends_at?: string | null;
  capacity: number;
  price_min: number;
  price_max: number;
  currency: string;
  cover_image_url: string;
  organizer_name: string;
  contact_email: string;
  contact_phone: string;
  tags: string[];
  beneficiary?: string;
  donation_target?: number;
  donation_raised?: number;
  created_by: string;
  created_by_name: string;
  updated_by?: string | null;
  published_at?: string | null;
  created_at: string;
  updated_at: string;
  going_count: number;
  going_names: string[];
  review_count: number;
  rating_avg: number;
}

export interface Pagination {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface EventListResponse {
  data: Event[];
  pagination: Pagination;
}

export interface EventQuery {
  q?: string;
  type?: EventType | '';
  city?: string;
  status?: EventStatus;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface EventArtist {
  id: string;
  event_id: string;
  catalog_artist_id?: string;
  name: string;
  role?: string;
  photo_url: string;
  created_at: string;
  updated_at: string;
}

export interface TicketType {
  id: string;
  event_id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  capacity: number;
  available: number;
  active: boolean;
  created_at: string;
}

export interface TicketOrder {
  id: string;
  invoice_number: string;
  event_id: string;
  ticket_type_id: string;
  event_title: string;
  ticket_name: string;
  quantity: number;
  unit_price: number;
  gross_amount: number;
  currency: string;
  status: string;
  payment_method?: string;
  payment_type?: string;
  va_number?: string;
  bill_key?: string;
  biller_code?: string;
  qr_url?: string;
  deeplink_url?: string;
  expires_at?: string | null;
  snap_token?: string;
  redirect_url?: string;
  created_at: string;
  updated_at: string;
}

export interface TicketAttendee {
  name: string;
  email: string;
  phone: string;
}

export type TicketVerificationStatus = 'valid' | 'checked_in' | 'invalid';

export interface TicketVerification {
  status: TicketVerificationStatus;
  event_title: string;
  event_starts_at: string;
  venue_name: string;
  venue_address: string;
  ticket_name: string;
  attendee_name: string;
  invoice_number: string;
  checked_in_at?: string | null;
}

export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  concert: 'Konser',
  charity: 'Amal',
  community: 'Komunitas',
};
