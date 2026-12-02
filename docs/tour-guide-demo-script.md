# CaTour App Demo Script

## Demo Goal

Show how CaTour connects the admin, tour guide, and tourist experiences through one live tour session.

## Before Starting

- Open the admin app and the tourist/guide app in separate browser tabs or devices.
- Sign in with prepared demo accounts for an admin, a tour guide, and a tourist.
- Prepare one destination, one tour type, and one guide availability slot for today.
- Keep one backup slot available in case the first slot is already full.

## 1. Introduce the App

**Say:**

> CaTour brings tour planning, tourist registration, live tour progress, and session monitoring into one connected workflow. I will demonstrate the journey from scheduling a guide to completing a tour.

## 2. Configure the Guide as Admin

1. Open **Tour Guides Management**.
2. Select **Add Tour Guide**.
3. Enter the guide's name, contact details, nationality, and address.
4. Upload a profile photo if one is available.
5. Select **Create Guide**.
6. Select **Assign Dest.** for the new guide.
7. Choose the tour type and its destinations, then save the assignment.
8. Open the guide's schedule and add a date, start time, end time, and maximum number of tourists.

**Say:**

> The administrator controls who can lead a tour, which destinations they can cover, and how many tourists each time slot can accept.

## 3. Publish and Review the Slot

1. Open **Tourguide Schedules**.
2. Confirm the new slot appears under **Tour Session Slots**.
3. Point out the guide, tour type, date, time, remaining spots, and joined count.
4. Use **Refresh** if the slot does not appear immediately.

**Say:**

> This schedule is the shared availability index. The live session roster will be created from this slot when the tour begins or when the first participant joins.

## 4. Join as a Tourist

1. Switch to the tourist app and sign in.
2. Open the available tours or the guide's published slot.
3. Select the prepared tour.
4. Confirm the tour details and join the session.
5. Return to the admin schedule and show that the joined count changed.

**Say:**

> A tourist joins through the published slot. The booking is checked against capacity and conflicts, then mirrored into the shared session roster.

## 5. Start the Tour as Guide

1. Switch to the guide app and open the assigned session.
2. Review the tourist list.
3. Generate or display the session QR code.
4. On the tourist device, scan the QR code to check in.
5. Start the tour.
6. Mark the first destination stop as visited.

**Say:**

> Check-in changes the tourist's roster status, while starting the tour changes the shared session from pending to active. Every stop is recorded against this same session.

## 6. Monitor the Live Session as Admin

1. Return to **Tourguide Schedules**.
2. Open **View** for the active slot or session.
3. Show the tourist names, check-in status, guide, destinations, and session status.
4. Explain that **Cancel** is only available while a session is pending.

**Say:**

> The admin view is not a separate copy of the tour. It reads the same session state used by the guide and tourist experiences, so the roster and status stay consistent.

## 7. Complete the Tour

1. On the guide app, mark the remaining stops as visited.
2. End the tour.
3. Open the tourist history or feedback screen.
4. Submit feedback from the tourist account.
5. Refresh the admin view and show the completed status.

**Say:**

> When the guide ends the tour, the session becomes completed and the tourist can finish the feedback flow. This closes the journey from scheduling to post-tour review.

## Closing

**Say:**

> CaTour gives each role the tools it needs while keeping one source of truth for the tour session: the admin schedules and monitors, the guide operates the tour, and the tourist joins, checks in, follows the route, and reviews the experience.

## Demo Recovery Notes

- If a slot is missing, use **Refresh** on the scheduling page and verify the guide, date, and tour type assignment.
- If the joined count changes but names are delayed, refresh the schedule and open **View** again.
- Do not cancel an active session; cancellation is intended for pending sessions.
- If the tourist cannot join, confirm the slot still has available spots and that the tourist is signed in with the prepared account.