# Step 2.2 — the screens of the purchase

The designer's frames (canvas 01, page `Purchase`, 2027-01-02, version `1798893051-a7d1`) written out for whoever builds them without opening the canvas. The words are in `step-2.2-copy.md`. The canvas is a target drawn with the design system's tokens, never a reason to write a control of our own: a button, a field, a dialog, an alert, a radio comes from MUI and `packages/mui` / `packages/ui`, and where the frame and the project's component differ by a few pixels the component wins.

"Phone" is a width under 600 px (`xs`), "desktop" everything above it.

## The program's card and step 1 of the dialog

Both are today's. What changes:

- the price and the period are written for the page's language;
- a **free program** shows `grid.freeLabel` where the price stands, and the period after it joined by “ · ” where a priced program has “/”: «Безкоштовно · 3 дні». The period is the same value a priced card shows;
- the dialog's button `grid.modalActionLabel` opens step 2 for a priced program, and the lead form for a free program and for a program without a price.

## Step 2 of the dialog

The same dialog (600 px wide, a margin of 16 px on a phone and 32 px on a desktop), not a second one. The title stays the program's name. To its left a back arrow (`buy.backLabel`, inactive while the payment is opening) returns to step 1; to its right the cross closes the dialog.

From top to bottom, 24 px between the blocks:

1. An alert above the form, only for "too many attempts" (warning, `buy.rateText`) and "payments do not work" (error, `buy.downText` with the link `buy.contactCoach` to the contact page). The form below it stays as typed.
2. The price and the period, as in step 1.
3. **The ways to pay**, a radio group with the heading `buy.wayLegend`: two bordered cards, 8 px apart, the whole card is the label. The chosen one has the primary border, a light primary background and a primary title. The first is chosen when the step opens.
   - `buy.autoTitle`, under it `buy.autoSummary`. Chosen, it opens the consent under a divider: a list of four rows, label on the left and value on the right (one under the other on a phone), then `buy.consentAgree`.
     - `consentTodayLabel`: the amount alone, bold;
     - `consentNextLabel`: `consentNextValue`, bold;
     - `consentThenLabel`: `consentThenValue`;
     - `consentCancelLabel`: `consentCancelValue`.
   - `buy.onceTitle`, under it `buy.onceSummary`. Chosen, it opens `buy.onceDetail` under a divider.
   - The opened part is tied to its radio by `aria-describedby`.
   - A program sold for one period only has no radio group: one recessed block with a calendar icon and `buy.onceOnly`.
4. Name and email, both required. `buy.emailHint` stands under the email while it has no error. Errors come under the field, when it is left or when the form is sent: empty or malformed, each with its own sentence. The error is tied to its field (`aria-describedby`, `aria-invalid`) and is read out.

Under a divider: the button `buy.submit`, full width, large, **inactive until both fields are valid** and while the payment is opening. While it opens: a spinner and `buy.submitPending`, the whole form is inactive, and after about 10 seconds `buy.pendingLong` appears under the button (`role="status"`). Under the button `buy.cardNote`; under it the line `grid.offerAcceptLabel`, the whole of it a link to the offer, absent while the offer has no text.

**Answers that replace the form.** A recessed panel: icon, title, the typed email where named, the text. Under the divider the actions: side by side on a desktop with the main one on the right, one under the other on a phone with the main one on top.

| Answer                              | Look    | Role     | Title, text                   | The typed email | Actions, the main one last                                                   |
| ----------------------------------- | ------- | -------- | ----------------------------- | --------------- | ---------------------------------------------------------------------------- |
| `SIGN_IN`, the email has an account | info    | `status` | `accountTitle`, `accountText` | shown           | `accountOther` (text), **`accountSignIn`** (contained): leads to `signInUrl` |
| `SET_PASSWORD`                      | warning | `status` | `noPassTitle`, `noPassText`   | shown           | `contactUs` (text), **`accountOther`** (outlined)                            |
| `WRITE_TO_US`                       | warning | `alert`  | `manualTitle`, `manualText`   |                 | `grid.modalDismissLabel` (text), **`contactUs`** (contained)                 |
| `NOT_FOR_SALE`                      | warning | `alert`  | `offSaleTitle`, `offSaleText` |                 | `seePrograms` (text): closes the dialog, **`contactCoach`** (contained)      |

`accountOther` returns to the form: the way to pay and the name are kept, the email field has the focus with its text selected.

## Back from the sign-in without a payment

A message above the heading of the programs on the storefront page, in the width of the grid: a bordered block with a 4 px stripe of its colour on the left, an icon, the title (`h2`), the text, the actions, and a cross that closes it (`grid.modalDismissLabel`).

| Reason               | Look    | Role     | Title               | Text                                                                                                  | Actions                                                                                                        |
| -------------------- | ------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `ALREADY_YOURS`      | success | `status` | `back.ownedTitle`   | `ownedUntil` with a date; `ownedRenews` when it renews by itself; `ownedNoDate` when there is no date | `openApp` (contained)                                                                                          |
| `PAYMENT_PROCESSING` | info    | `status` | `back.pendingTitle` | `pendingText`                                                                                         | none                                                                                                           |
| `NOT_FOR_SALE`       | warning | `alert`  | `back.offSaleTitle` | `buy.offSaleText`                                                                                     | `buy.contactCoach` (contained)                                                                                 |
| `PAYMENTS_DOWN`      | error   | `alert`  | `back.downTitle`    | `downText`                                                                                            | `errors.retryLabel` (contained): opens step 2 of that program, where we know it; `buy.contactCoach` (outlined) |
| `LINK_UNKNOWN`       | info    | `status` | `back.staleTitle`   | `staleText`                                                                                           | none                                                                                                           |

## The page after the payment (2.2b)

The site's header and footer as on every page. A column of at most 560 px, 120 px from the top, 24 px between the blocks. The language switch keeps the buyer on the same page.

- **Checking.** Centred: a spinner, `checkingTitle`, `checkingText`. After about a minute a bordered note with `checkingLong`. `role="status"`.
- **Paid.** A success icon with `paidTitle`, then `paidLine`. Then, in this order:
  - **the address card** (a buyer without a password): `mailLead`, the address large and bold in a recessed block, `mailHint`, and the actions `fixAddress` (outlined, a pencil) and `resend` (text). On a phone one under the other.
    - _Fixing._ The address gives way to the field `newEmailLabel` with the address in it, `fixSubmit` (inactive until the address is valid) and `cancel`. Sending: a spinner, `resendPending`, the field inactive. Failed: an error alert with `fixFailed` above the field, the field stays as typed. Malformed: `buy.emailInvalid` under the field.
    - _Fixed._ The new address and a success note `fixDone`.
    - _Refused._ A warning note `fixRefused` with the action `buy.contactUs`.
    - _The password is set already_ (after fixing or sending again). An info note `passwordSet` with the action `signIn`; the hint, the two actions and the note about the password disappear.
    - _Sent again._ A success note `resendDone`. _The limit._ A warning note `resendLimit` with the action `buy.contactUs`, and `resend` inactive.
    - _The address is not shown._ In place of all this `addressHidden` and the button `buy.contactUs`.
  - **the note about the password**, auto-renewal only, a warning note with a key icon: `noPasswordNoRenewal`, or `noPasswordNoRenewalNoDate` where the dates are not known. Absent where the address is not shown, where the password is set and where the buyer has an account;
  - where the dates are not known, an info note `accessInLetter`;
  - **the receipt**, a bordered list: `rowProgram`, `rowAmount`, `rowAccess` (absent where the dates are not known), `rowNext`: a date, or `rowNextNone` for one period, or `rowNextInLetter` where the dates are not known. Label and value side by side, on a phone one under the other.
- **Paid, the buyer has a password.** In place of the address card a block with a spinner and `openingApp` (`role="status"`), the button `back.openApp`, large and full width, and `openingAppHint`; the app opens by itself. The receipt stands under it.
- **Not paid.** Centred: an error icon, `notPaidTitle`, `notPaidText` (`role="alert"`), then `errors.retryLabel` (contained) and `buy.contactCoach` (outlined). "Try again" opens step 2 of the program's dialog with the way to pay, the name and the email filled in, and with empty fields for a buyer with an account.
- **The link is no longer valid.** Centred: a broken link icon, `staleTitle`, `staleText`, then `buy.seePrograms` (contained), `signIn` (outlined) and `buy.contactUs` (text).
