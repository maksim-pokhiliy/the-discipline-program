# Step 1.4 — gate record

**The step.** An athlete whose subscription is closed sees a text in the iOS app in place of the training, and the web wall gets from the server what its pay button of 2.3 needs. Prompt: `step-1.4-prompt.md`. Mode full, calibre full, stock (a cloud container).

## The contour, 2026-12-30

Sent to him with the picture of the closed day as the app draws it, "Training number: 1", "Subscription inactive", "Program access is paused.", and an example: the period ends on 10 January, the charge fails, the 48 hours of grace run out on the 12th, and from then on every date, past, future or a rest day, shows that text. He was also told, with no question put:

- Signing in and the profile work as before. The text says nothing of paying: outside the United States Apple's guidelines still forbid a call to pay elsewhere (<https://developer.apple.com/APP-store/review/guidelines/>, read on 2026-12-30).
- After a payment the training comes back when the athlete turns the day or restarts the app, because the app reads a day only then.
- Only an enrollment that is tied to a subscription can close. By the initiative's documents production has no subscription, so the release closes nobody.
- Web: the wall stands since 1.1a. The server now also says why a program is closed and which subscription pays for it. The screen stays as it is until 2.3.
- Not in the step: the coach's false alarm (SB-136), proposed for 3.2, before the sales open; the iOS athletes without an enrollment (SB-11), who stay open until 4.1.
- The golden contract tests compare us with the old backend, which no longer runs. So today's answers are pinned by our own tests before the change: an open day may not change by a byte. Another test proves that a closed day cannot crash the app. No migration is expected.

The questions, and his answers of the same day:

1. **"The coach removed the athlete from the program or paused him. What does the app show?"** With the example: on 12 January the access closes for want of a payment, on the 20th the coach removes the athlete, and he sees the trainings again, because the enrollment is gone. Recommended: for an enrollment tied to a subscription, "There is no program for today", as the program disappears on the web too; everybody else as now. «вообще не понял о чём речь. поясни немного детальнее пожалуйста». Explained to him anew with one athlete and three dates; he asked «а как предлагаешь закрывать дыру?» and was shown a check on our server, no release of the app and no migration, that reads the last enrollment of the athlete in that program:

   | The enrollment                                      | What the app shows              |
   | --------------------------------------------------- | ------------------------------- |
   | none                                                | the training, as now            |
   | there, without a subscription (the coach added him) | the training, as now            |
   | with a subscription, the access is open             | the training                    |
   | with a subscription, the grace has run out          | "Subscription inactive"         |
   | with a subscription, paused or removed by the coach | "There is no program for today" |

   He was also told that the trainings come back when the coach ends the pause or adds the athlete again, or when the athlete buys the program anew. «да, делаем». This is D-32.

2. **"The mode: full or hybrid?"** «полный».
3. **"Is your check needed at the end?"** The idea: the real app in the browser through Appetize, tunnelled to his local database. He opens a training, closes the subscription with a command, sees the text on yesterday, today and tomorrow, checks the sign-in and the profile, and brings the subscription back. If the build does not start, the same answers are read with commands in the terminal. «буду».
4. **What goes out** was not put as a question; he answered it himself: «пушить и мержить можно всё что идёт без моей проверки, а что с проверкой - создавай ПР и без мержа». So the documents are pushed and merged, and the pull request with the code is opened and waits for his check and his word.
