# WhatsApp templates

Create these in Meta → WhatsApp Manager → Message templates → Create. Category **Utility**, language **English**.
Each template must have exactly the number of `{{n}}` shown (the site sends that many). Then put the name in the env variable.

| # | Template name | Env variable | Variables | Sent when |
|---|---|---|---|---|
| 1 | `bokking_confirmation` (already approved) | `WHATSAPP_TEMPLATE_CONFIRMATION` | 10 | Booking confirmed |
| 2 | `mb_payment_received` | `WHATSAPP_TEMPLATE_RECEIVED` | 7 | Guest uploaded the payment screenshot |
| 3 | `mb_booking_rescheduled` | `WHATSAPP_TEMPLATE_RESCHEDULE` | 7 | Booking moved to another date/slot |
| 4 | `mb_booking_cancelled` | `WHATSAPP_TEMPLATE_CANCELLATION` | 3 | Booking cancelled |
| 5 | `mb_booking_reminder` | `WHATSAPP_TEMPLATE_REMINDER` | 6 | Reminder on the day |
| 6 | `mb_admin_payment_alert` | `WHATSAPP_TEMPLATE_ADMIN_ALERT` | 8 | Admin: payment to verify |
| 7 | `mb_enquiry_alert` | `WHATSAPP_TEMPLATE_ENQUIRY_ALERT` | 4 | Admin: new enquiry / guest left at the payment page |

## 2. mb_payment_received (7)
```
Hi {{1}}, we have received your payment screenshot for booking {{2}}. Our team is checking it and you will get a confirmation message shortly.

Date: {{3}}
Time: {{4}}
Theatre: {{5}}, {{6}}

Check your booking status here: {{7}}

Thank you for choosing Movie Bash.
```
Samples: Priya, MBEC-ABC123, Sat 12/12/2026, 6:30 PM - 8:30 PM, Couple Theater, Electronic City, https://moviebash.in/ticket/MBEC-ABC123

## 3. mb_booking_rescheduled (7)
```
Hi {{1}}, your Movie Bash booking {{2}} has been rescheduled.

New date: {{3}}
New time: {{4}}
Theatre: {{5}}, {{6}}

View your updated ticket here: {{7}}

See you soon at Movie Bash.
```

## 4. mb_booking_cancelled (3)
```
Hi {{1}}, your Movie Bash booking {{2}} for {{3}} has been cancelled. If you need any help, please reply to this message or call us.
```

## 5. mb_booking_reminder (6)
```
Hi {{1}}, this is a reminder of your celebration at Movie Bash today.

Booking ID: {{2}}
Time: {{3}}
Theatre: {{4}}, {{5}}
Balance to pay at the venue: {{6}}

Please carry a valid ID. See you soon!
```

## 6. mb_admin_payment_alert (8)
```
A guest has uploaded an advance payment for booking {{1}}.

Guest: {{2}}
WhatsApp: {{3}}
Occasion: {{4}}
When: {{5}}
Room: {{6}}
Total: {{7}}

Please check the screenshot and confirm the booking here: {{8}}

Movie Bash team alert
```

## 7. mb_enquiry_alert (4)
```
New enquiry from {{1}} ({{2}}).

Details: {{3}}
Message: {{4}}

Please call or message them soon.
```

## 1. bokking_confirmation (10) — already approved
Variables in order: name, booking ID, date, time, theatre, branch, total, paid, balance, ticket link.
