# Tour Session Data Flow

`tourTypes/{tourTypeId}` owns the ordered destination IDs for a tour type. A
guide availability slot identifies the guide, date, time range, capacity, and
joined user IDs. `sessions/{sessionId}` is the shared source of truth for the
created tour instance and its live roster. The admin, guide, and tourist screens
must converge on this same document rather than keeping separate session state.

## Role responsibilities

- **Admin** assigns qualified guides and slots, monitors all sessions, and can
   cancel a pending session. The admin scheduling screen may also create a
   manually scheduled `pending` session using the same session fields; it should
   not be treated as a second live-session model.
- **Tour guide** creates or reuses the slot session, generates the QR code,
   starts and ends the tour, and records completed stops.
- **Tourist** joins through an assigned slot or a valid QR flow, checks in,
   follows the live session, views history, and can cancel before check-in.

`tourGuides/{guideId}.availabilitySlots` is the scheduling and capacity index;
it is not a replacement for the session roster. `bookings/{sessionId}` is an
admin-facing mirror of `sessions/{sessionId}` and uses `On-going`, `Completed`,
or `Cancelled` display statuses.

## Lifecycle

1. Admin assigns a qualified guide and slot; the session starts as `pending`.
2. A verified tourist joins through the slot transaction. The same operation
   checks conflicts and atomically increments the booked count.
3. The join is mirrored to the session roster as `Joined`.
4. A valid session QR checks the registration and changes it to `Checked-In`.
5. The guide changes the session to `active`, marks ordered stops visited, and
   changes it to `ended`. Each stop visit is keyed by session, stop, and
   tourist so analytics writes are idempotent.
6. The feedback flow closes the session after feedback is collected.

Cancellation is allowed only while the session is pending. The roster entry is
retained as `Cancelled`, the slot count is decremented transactionally, and a
new registration is required to join again.

The shared service validates the same status transitions used by the UI:
`pending -> active -> ended`, or `pending -> Cancelled`. Repeating the current
status is allowed, but reopening an ended session or cancelling an active one is
rejected.

All role surfaces should read `sessions/{sessionId}.status` and the roster entry
status rather than maintaining local status flags. Firestore rules restrict
session reads to admins, the guide, and registered tourists; slot locks can be
written only by admins or the guide that owns the lock. Notifications carry a
typed event and entity reference; `getNotificationTarget` is the shared route
map for deep links and parent fallbacks.