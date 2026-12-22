/**
 * The wording of every WhatsApp message. The same text is registered in Meta as the template (see
 * docs/WHATSAPP_TEMPLATES.md, kept identical by tests/message-formats.test.ts) and sent as a plain
 * message when no template name is set. {{n}} is the n-th variable.
 */
export const MESSAGE_FORMATS = {
  confirmation: `🎟️ *BOOKING CONFIRMED* 🎬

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
Team MovieBash 🍿`,
  reschedule: `🔁 *YOUR BOOKING IS RESCHEDULED* 🎬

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
Team MovieBash 🍿`,
  received: `⏳ *PAYMENT TO VERIFY* 🎬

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

Team MovieBash 🍿`,
  cancellation: `❌ *BOOKING CANCELLED*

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

Team MovieBash 🍿`,
  reminder: `⏰ *BOOKING REMINDER* 🎬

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
Team MovieBash 🍿`,
  admin_alert: `🔔 *PAYMENT TO VERIFY*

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

MovieBash Team Alert`,
  enquiry_alert: `📩 *NEW ENQUIRY*

A guest is waiting to hear from the MovieBash team. Here are the details.

Name: {{1}}
Phone: {{2}}
Details: {{3}}
Message: {{4}}
Branch: {{5}}

Please contact them soon.
MovieBash Team Alert`,
  completed: `✅ *BOOKING COMPLETED* 🎬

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
Team MovieBash 🍿`,
  daily_report: `📊 *DAILY REPORT* 🎬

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

MovieBash Team Report`,
  tomorrow_list: `📅 *TOMORROW'S BOOKINGS* 🎬

Date: {{1}}
Branch: {{2}}
Bookings: {{3}}

{{4}}

💰 *Branch total*
{{5}}

All branches: {{6}}

MovieBash Team Report`,
} as const;

export const fillMessage = (format: string, values: string[]) => format.replace(/\{\{(\d+)\}\}/g, (_, n) => values[Number(n) - 1] ?? '—');
