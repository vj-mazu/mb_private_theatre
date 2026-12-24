# WhatsApp templates

Create these in Meta → WhatsApp Manager → Message templates → Create. Category **Utility**, language **English**.
Templates belong to one WhatsApp account, so a new sender number needs all of them again. Then put the name in the env
variable and restart the site. Do not type `₹`: the site sends it.

| # | Template name | Env variable | Variables | Sent when |
|---|---|---|---|---|
| 1 | `booking_confirmation_utility` | `WHATSAPP_TEMPLATE_CONFIRMATION` | 18 | Booking confirmed (a copy goes to the admin number) |
| 2 | `booking_reschedule_utility` | `WHATSAPP_TEMPLATE_RESCHEDULE` | 17 | Date or slot changed |
| 3 | `booking_received_utility` | `WHATSAPP_TEMPLATE_RECEIVED` | 10 | Guest uploaded the payment screenshot |
| 4 | `booking_cancellation_utility` | `WHATSAPP_TEMPLATE_CANCELLATION` | 9 | Booking cancelled |
| 5 | `booking_reminder_utility` | `WHATSAPP_TEMPLATE_REMINDER` | 11 | Automatic at 8:30 PM the night before (also the admin "Send reminder" button) |
| 6 | `admin_payment_alert_utility` | `WHATSAPP_TEMPLATE_ADMIN_ALERT` | 10 | Team: payment to verify |
| 7 | `enquiry_alert_utility` | `WHATSAPP_TEMPLATE_ENQUIRY_ALERT` | 5 | Team: new enquiry or unpaid booking |
| 8 | `booking_completed` | `WHATSAPP_TEMPLATE_COMPLETED` | 18 | Booking closed: final bill (a copy goes to the admin number) |
| 9 | `daily_revenue_report` | `WHATSAPP_TEMPLATE_DAILY_REPORT` | 8 | Automatic at 3:00 AM: yesterday's money received, branch by branch (to `WHATSAPP_REPORT_NUMBER`) |
| 10 | `tomorrow_bookings_list` | `WHATSAPP_TEMPLATE_TOMORROW_LIST` | 6 | Automatic at 10:00 PM: tomorrow's bookings, one message per branch (to `WHATSAPP_REPORT_NUMBER`) |

**Changed (Dec 2026):** templates 1, 2, 3, 4, 5, 6 and 8 now include `Phone` (`WhatsApp` in `admin_alert`), `Occasion` (event name such as Birthday, Anniversary, Bride to be), and `Age / Anniversary` (blank values show "—"). `tomorrow_bookings_list` also includes phone and occasion inside variable 4 (no template change needed in Meta). The `Branch:` variable carries the branch's message name, for example "Hosa Road, Electronic City" (Admin → Branches). Meta does not let you add variables to an approved template, so create new templates for 1, 2, 3, 4, 5, 6 and 8 and point their env variables at them. Until then the old templates keep working: the site tries the newest variable layout first and falls back to the older layouts when Meta says the variable count is different.

Templates approved earlier (for example `bokking_confirmation` and `booking_*` with 10 variables) keep working until they are replaced.

## 1. booking_confirmation (18)
```
🎟️ *BOOKING CONFIRMED* 🎬

Hi {{1}},

Thank you for choosing us! Your booking is confirmed. 😊

🎫 *Booking Details*
Ticket No: {{2}}
Phone: {{3}}
Occasion: {{4}}
Date: {{5}}
Time: {{6}}
Theatre: {{7}}
Branch: {{8}}

🎉 *Package Details*
Package: {{9}}
Inclusions: {{10}}
Cake: {{11}}
Add-ons: {{12}}
Notes: {{13}}
Age / Anniversary: {{14}}

💰 *Payment Summary*
Total: {{15}}
Advance Paid: {{16}}
Balance Due: {{17}}

🎟️ Ticket: {{18}}

Please carry a valid ID proof.
Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-01 | 3) +919876543210 | 4) Birthday | 5) Sat, 12/12/2026 | 6) 6:30 PM - 8:30 PM | 7) Celebration Theater | 8) Hosa Road, Electronic City | 9) Premium | 10) Decoration, 500 g cake, fog entry | 11) Black Forest | 12) Bouquet | 13) Name on cake: Happy Birthday Priya | 14) 25 | 15) ₹2,999 | 16) ₹500 | 17) ₹2,499 | 18) https://moviebash.in/ticket/MBEC-01

## 2. booking_reschedule (17)
```
🔁 *YOUR BOOKING IS RESCHEDULED* 🎬

Hi {{1}},

Your booking has been rescheduled. Here are the new details. 😊

🎫 *Booking Details*
Ticket No: {{2}}
Phone: {{3}}
Occasion: {{4}}
New Date: {{5}}
New Time: {{6}}
Theatre: {{7}}
Branch: {{8}}

🎉 *Package Details*
Package: {{9}}
Inclusions: {{10}}
Cake: {{11}}
Add-ons: {{12}}
Age / Anniversary: {{13}}

💰 *Payment Summary*
Total: {{14}}
Advance Paid: {{15}}
Balance Due: {{16}}

🎟️ Ticket: {{17}}

Please carry a valid ID proof.
Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-ABC123 | 3) +919876543210 | 4) Birthday | 5) Sat, 12/12/2026 | 6) 6:30 PM - 8:30 PM | 7) Celebration Theater | 8) Hosa Road, Electronic City | 9) Premium | 10) Decoration, 500 g cake, fog entry | 11) Black Forest | 12) Bouquet | 13) 25 | 14) ₹2,999 | 15) ₹500 | 16) ₹2,499 | 17) https://moviebash.in/ticket/MBEC-ABC123

## 3. booking_received (10)
```
⏳ *PAYMENT TO VERIFY* 🎬

Hi {{1}},

We have received your payment screenshot. 😊

🎫 *Booking Details*
Ticket No: {{2}}
Phone: {{3}}
Occasion: {{4}}
Age / Anniversary: {{5}}
Date: {{6}}
Time: {{7}}
Theatre: {{8}}
Branch: {{9}}

Our team is verifying your payment. You will receive a confirmation shortly.

🔎 Check Status: {{10}}

Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-ABC123 | 3) +919876543210 | 4) Birthday | 5) 25 | 6) Sat, 12/12/2026 | 7) 6:30 PM - 8:30 PM | 8) Celebration Theater | 9) Electronic City | 10) https://moviebash.in/ticket/MBEC-ABC123

## 4. booking_cancellation (9)
```
❌ *BOOKING CANCELLED*

Hi {{1}},

Your booking has been cancelled.

Ticket No: {{2}}
Phone: {{3}}
Occasion: {{4}}
Age / Anniversary: {{5}}
Date: {{6}}
Branch: {{7}}

💰 *Refund Details*
Paid Amount: {{8}}
Refund Amount: {{9}}
Any refund amount will be sent to you by our team.

For any help, please call or WhatsApp us on +91 99029 23656.

Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-ABC123 | 3) +919876543210 | 4) Birthday | 5) 25 | 6) Sat, 12/12/2026 | 7) Electronic City | 8) ₹500 | 9) ₹500

## 5. booking_reminder (11)
```
⏰ *BOOKING REMINDER* 🎬

Hi {{1}},

Your celebration with us is {{2}}! 🎉

🎫 *Booking Details*
Ticket No: {{3}}
Phone: {{4}}
Occasion: {{5}}
Age / Anniversary: {{6}}
Time: {{7}}
Theatre: {{8}}
Branch: {{9}}

💰 Balance Due: {{10}}

📋 *Please note*
• Alcohol, smoking and pets are not allowed.
• Party poppers and snow sprays are not allowed.
• Please vacate the theatre by your end time.
• Damages are charged, and a cleaning fee of up to ₹500 applies if extensive cleaning is needed.
• OTT: please use your own subscription.

Full terms: {{11}}

Please carry a valid ID proof.
For any help, call or WhatsApp us on +91 99029 23656.
Team MovieBash 🍿
```
Samples: 1) Priya | 2) tomorrow, Sat 12/12/2026 | 3) MBEC-01 | 4) +919876543210 | 5) Birthday | 6) 25 | 7) 6:30 PM - 8:30 PM | 8) Celebration Theater | 9) Electronic City | 10) ₹2,499 | 11) https://moviebash.in/terms-and-conditions

## 6. admin_payment_alert (10)
```
🔔 *PAYMENT TO VERIFY*

Booking: {{1}}

👤 *Guest Details*
Name: {{2}}
WhatsApp: {{3}}
Occasion: {{4}}
Age / Anniversary: {{5}}

🎬 *Booking Details*
When: {{6}}
Theatre: {{7}}
Branch: {{8}}
Total: {{9}}

Check the screenshot and confirm here: {{10}}

MovieBash Team Alert
```
Samples: 1) MBEC-ABC123 | 2) Priya | 3) +919876543210 | 4) Birthday | 5) 25 | 6) Sat, 12/12/2026 · 6:30 PM - 8:30 PM | 7) Celebration Theater | 8) Electronic City | 9) ₹2,999 | 10) https://moviebash.in/admin/bookings/12

## 7. enquiry_alert (5)
```
📩 *NEW ENQUIRY*

A guest is waiting to hear from the MovieBash team. Here are the details.

Name: {{1}}
Phone: {{2}}
Details: {{3}}
Message: {{4}}
Branch: {{5}}

Please contact them soon.
MovieBash Team Alert
```
Samples: 1) Priya | 2) +919876543210 | 3) Birthday, 12/12/2026 | 4) Do you have a room for 8 people? | 5) Electronic City

## 8. booking_completed (18)
```
✅ *BOOKING COMPLETED* 🎬

Hi {{1}},

Thank you for celebrating with us! Here is your final bill. 😊

🎫 *Booking Details*
Ticket No: {{2}}
Phone: {{3}}
Occasion: {{4}}
Date: {{5}}
Time: {{6}}
Theatre: {{7}}
Branch: {{8}}

🎉 *What You Had*
Package: {{9}}
Cake: {{10}}
Add-ons: {{11}}
Age / Anniversary: {{12}}

💰 *Final Payment Summary*
Discount: {{13}}
Total: {{14}}
Advance Paid: {{15}}
Balance Paid: {{16}}
Balance Due: {{17}}

🎟️ Ticket: {{18}}

We hope you had a wonderful time. Do visit us again!
Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-01 | 3) +919876543210 | 4) Birthday | 5) Sat, 12/12/2026 | 6) 6:30 PM – 8:30 PM | 7) Celebration Theater | 8) Electronic City | 9) Kids Premium (+2 extra person) | 10) White Forest · 1 kg ₹600 | 11) Custom cake ₹800, DSLR Photography ₹1,500, Fog entry ×2 ₹600, 1 extra hour(s) ₹1,000 | 12) 25 | 13) ₹500 | 14) ₹5,047 | 15) ₹500 | 16) ₹4,547 | 17) ₹0 | 18) https://moviebash.in/ticket/MBEC-01

## 9. daily_revenue_report (8)
```
📊 *DAILY REPORT* 🎬

Date: {{1}}

💰 *Money received*
Total: {{2}}
By payment type: {{3}}

🏢 *By branch*
{{4}}

🎟️ *Bookings*
{{5}}

🧾 *Revenue and profit*
Booking revenue: {{6}}
Expenses: {{7}}
Net profit: {{8}}

MovieBash Team Report
```
Samples: 1) Sat, 19/12/2026 | 2) ₹18,400 | 3) Cash ₹6,400 · UPI ₹12,000 | 4) Hosa Road, Electronic City ₹11,200 · 9th Main Road, BTM 1st Stage ₹7,200 | 5) 9 bookings: 7 closed, 2 not closed yet | 6) ₹21,500 | 7) ₹1,800 | 8) ₹19,700

## 10. tomorrow_bookings_list (6)
```
📅 *TOMORROW'S BOOKINGS* 🎬

Date: {{1}}
Branch: {{2}}
Bookings: {{3}}

{{4}}

💰 *Branch total*
{{5}}

All branches: {{6}}

MovieBash Team Report
```
Samples: 1) Sun, 20/12/2026 | 2) Hosa Road, Electronic City | 3) 3 | 4) 1) 10:00 AM – 12:00 PM, Couple Theater, Ravi, 9876543210, Birthday, Age/Anniv 25, total ₹2,999, balance ₹2,499 · 2) 12:15 PM – 2:15 PM, Celebration Theater, Priya, 9876543211, Anniversary, total ₹3,499, balance ₹2,999 | 5) Total ₹6,498 · Advance received ₹1,000 · Balance to collect ₹5,498 | 6) 5 bookings · Total ₹11,200 · Balance ₹9,000

Variable 4 holds the list on one line (WhatsApp does not allow line breaks inside a variable). When a branch has too many bookings for one message it is sent in parts: the branch name then ends with "(part 1 of 2)".
