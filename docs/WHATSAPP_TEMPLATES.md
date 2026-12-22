# WhatsApp templates

Create these in Meta → WhatsApp Manager → Message templates → Create. Category **Utility**, language **English**.
Templates belong to one WhatsApp account, so a new sender number needs all of them again. Then put the name in the env
variable and restart the site. Do not type `₹`: the site sends it.

| # | Template name | Env variable | Variables | Sent when |
|---|---|---|---|---|
| 1 | `booking_confirmation_utility` | `WHATSAPP_TEMPLATE_CONFIRMATION` | 16 | Booking confirmed (a copy goes to the admin number) |
| 2 | `booking_reschedule_utility` | `WHATSAPP_TEMPLATE_RESCHEDULE` | 15 | Date or slot changed |
| 3 | `booking_received_utility` | `WHATSAPP_TEMPLATE_RECEIVED` | 7 | Guest uploaded the payment screenshot |
| 4 | `booking_cancellation_utility` | `WHATSAPP_TEMPLATE_CANCELLATION` | 6 | Booking cancelled |
| 5 | `booking_reminder_utility` | `WHATSAPP_TEMPLATE_REMINDER` | 8 | Automatic at 8:30 PM the night before (also the admin "Send reminder" button) |
| 6 | `admin_payment_alert_utility` | `WHATSAPP_TEMPLATE_ADMIN_ALERT` | 9 | Team: payment to verify |
| 7 | `enquiry_alert_utility` | `WHATSAPP_TEMPLATE_ENQUIRY_ALERT` | 5 | Team: new enquiry or unpaid booking |
| 8 | `booking_completed` | `WHATSAPP_TEMPLATE_COMPLETED` | 15 | Booking closed: final bill (a copy goes to the admin number) |
| 9 | `daily_revenue_report` | `WHATSAPP_TEMPLATE_DAILY_REPORT` | 8 | Automatic at 3:00 AM: yesterday's money received, branch by branch (to `WHATSAPP_REPORT_NUMBER`) |
| 10 | `tomorrow_bookings_list` | `WHATSAPP_TEMPLATE_TOMORROW_LIST` | 6 | Automatic at 10:00 PM: tomorrow's bookings, one message per branch (to `WHATSAPP_REPORT_NUMBER`) |

**Changed (Dec 2026):** templates 1, 2 and 8 got one more variable, `Age / Anniversary` (blank guests show "—"). The `Branch:` variable now carries the branch's message name, for example "Hosa Road, Electronic City" (Admin → Branches). Meta does not let you add a variable to an approved template, so create these as new templates (for example `booking_confirmation_v3`, `booking_reschedule_v3`, `booking_completed_v3`) and point the three env variables at them. Until then the old templates keep working: the site tries the 16 / 15 / 15 variable layout first, and falls back to the older layouts when Meta says the count is different, so the messages still go out (without the age line).

Templates approved earlier (for example `bokking_confirmation` and `booking_*` with 10 variables) keep working until they are replaced.

## 1. booking_confirmation (16)
```
🎟️ *BOOKING CONFIRMED* 🎬

Hi {{1}},

Thank you for choosing us! Your booking is confirmed. 😊

🎫 *Booking Details*
Ticket No: {{2}}
Date: {{3}}
Time: {{4}}
Theatre: {{5}}
Branch: {{6}}

🎉 *Package Details*
Package: {{7}}
Inclusions: {{8}}
Cake: {{9}}
Add-ons: {{10}}
Notes: {{11}}
Age / Anniversary: {{12}}

💰 *Payment Summary*
Total: {{13}}
Advance Paid: {{14}}
Balance Due: {{15}}

🎟️ Ticket: {{16}}

Please carry a valid ID proof.
Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-01 | 3) Sat, 12/12/2026 | 4) 6:30 PM - 8:30 PM | 5) Celebration Theater | 6) Hosa Road, Electronic City | 7) Premium | 8) Decoration, 500 g cake, fog entry | 9) Black Forest | 10) Bouquet | 11) Name on cake: Happy Birthday Priya | 12) 25 | 13) ₹2,999 | 14) ₹500 | 15) ₹2,499 | 16) https://moviebash.in/ticket/MBEC-01

## 2. booking_reschedule (15)
```
🔁 *YOUR BOOKING IS RESCHEDULED* 🎬

Hi {{1}},

Your booking has been rescheduled. Here are the new details. 😊

🎫 *Booking Details*
Ticket No: {{2}}
New Date: {{3}}
New Time: {{4}}
Theatre: {{5}}
Branch: {{6}}

🎉 *Package Details*
Package: {{7}}
Inclusions: {{8}}
Cake: {{9}}
Add-ons: {{10}}
Age / Anniversary: {{11}}

💰 *Payment Summary*
Total: {{12}}
Advance Paid: {{13}}
Balance Due: {{14}}

🎟️ Ticket: {{15}}

Please carry a valid ID proof.
Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-ABC123 | 3) Sat, 12/12/2026 | 4) 6:30 PM - 8:30 PM | 5) Celebration Theater | 6) Hosa Road, Electronic City | 7) Premium | 8) Decoration, 500 g cake, fog entry | 9) Black Forest | 10) Bouquet | 11) 25 | 12) ₹2,999 | 13) ₹500 | 14) ₹2,499 | 15) https://moviebash.in/ticket/MBEC-ABC123

## 3. booking_received (7)
```
⏳ *PAYMENT TO VERIFY* 🎬

Hi {{1}},

We have received your payment screenshot. 😊

🎫 *Booking Details*
Ticket No: {{2}}
Date: {{3}}
Time: {{4}}
Theatre: {{5}}
Branch: {{6}}

Our team is verifying your payment. You will receive a confirmation shortly.

🔎 Check Status: {{7}}

Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-ABC123 | 3) Sat, 12/12/2026 | 4) 6:30 PM - 8:30 PM | 5) Celebration Theater | 6) Electronic City | 7) https://moviebash.in/ticket/MBEC-ABC123

## 4. booking_cancellation (6)
```
❌ *BOOKING CANCELLED*

Hi {{1}},

Your booking has been cancelled.

Ticket No: {{2}}
Date: {{3}}
Branch: {{4}}

💰 *Refund Details*
Paid Amount: {{5}}
Refund Amount: {{6}}
Any refund amount will be sent to you by our team.

For any help, please call or WhatsApp us on +91 99029 23656.

Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-ABC123 | 3) Sat, 12/12/2026 | 4) Electronic City | 5) ₹500 | 6) ₹500

## 5. booking_reminder (8)
```
⏰ *BOOKING REMINDER* 🎬

Hi {{1}},

Your celebration with us is {{2}}! 🎉

🎫 *Booking Details*
Ticket No: {{3}}
Time: {{4}}
Theatre: {{5}}
Branch: {{6}}

💰 Balance Due: {{7}}

📋 *Please note*
• Alcohol, smoking and pets are not allowed.
• Party poppers and snow sprays are not allowed.
• Please vacate the theatre by your end time.
• Damages are charged, and a cleaning fee of up to ₹500 applies if extensive cleaning is needed.
• OTT: please use your own subscription.

Full terms: {{8}}

Please carry a valid ID proof.
For any help, call or WhatsApp us on +91 99029 23656.
Team MovieBash 🍿
```
Samples: 1) Priya | 2) tomorrow, Sat 12/12/2026 | 3) MBEC-01 | 4) 6:30 PM - 8:30 PM | 5) Celebration Theater | 6) Electronic City | 7) ₹2,499 | 8) https://moviebash.in/terms-and-conditions

## 6. admin_payment_alert (9)
```
🔔 *PAYMENT TO VERIFY*

Booking: {{1}}

👤 *Guest Details*
Name: {{2}}
WhatsApp: {{3}}
Occasion: {{4}}

🎬 *Booking Details*
When: {{5}}
Theatre: {{6}}
Branch: {{7}}
Total: {{8}}

Check the screenshot and confirm here: {{9}}

MovieBash Team Alert
```
Samples: 1) MBEC-ABC123 | 2) Priya | 3) +919876543210 | 4) Birthday Party | 5) Sat, 12/12/2026 · 6:30 PM - 8:30 PM | 6) Celebration Theater | 7) Electronic City | 8) ₹2,999 | 9) https://moviebash.in/admin/bookings/12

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

## 8. booking_completed (15)
```
✅ *BOOKING COMPLETED* 🎬

Hi {{1}},

Thank you for celebrating with us! Here is your final bill. 😊

🎫 *Booking Details*
Ticket No: {{2}}
Date: {{3}}
Time: {{4}}
Theatre: {{5}}
Branch: {{6}}

🎉 *What You Had*
Package: {{7}}
Cake: {{8}}
Add-ons: {{9}}
Age / Anniversary: {{10}}

💰 *Final Payment Summary*
Discount: {{11}}
Total: {{12}}
Paid: {{13}}
Balance Due: {{14}}

🎟️ Ticket: {{15}}

We hope you had a wonderful time. Do visit us again!
Team MovieBash 🍿
```
Samples: 1) Priya | 2) MBEC-01 | 3) Sat, 12/12/2026 | 4) 6:30 PM – 8:30 PM | 5) Celebration Theater | 6) Electronic City | 7) Kids Premium (+2 extra person) | 8) White Forest · 1 kg ₹600 | 9) Custom cake ₹800, DSLR Photography ₹1,500, Fog entry ×2 ₹600, 1 extra hour(s) ₹1,000 | 10) 25 | 11) ₹500 | 12) ₹5,047 | 13) ₹5,047 | 14) ₹0 | 15) https://moviebash.in/ticket/MBEC-01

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
Samples: 1) Sun, 20/12/2026 | 2) Hosa Road, Electronic City | 3) 3 | 4) 1) 10:00 AM – 12:00 PM, Couple Theater, Ravi, Age/Anniv 25, total ₹2,999, balance ₹2,499 · 2) 12:15 PM – 2:15 PM, Celebration Theater, Priya, total ₹3,499, balance ₹2,999 | 5) Total ₹6,498 · Advance received ₹1,000 · Balance to collect ₹5,498 | 6) 5 bookings · Total ₹11,200 · Balance ₹9,000

Variable 4 holds the list on one line (WhatsApp does not allow line breaks inside a variable). When a branch has too many bookings for one message it is sent in parts: the branch name then ends with "(part 1 of 2)".
