"use client";

import { type CreateContactSubmissionRequest } from "@repo/contracts/cms/contact";

import { api } from "../api";

import { type Submission, useSubmission } from "./use-submission";

export const useSubmitContact = (): Submission<CreateContactSubmissionRequest> =>
  useSubmission(api.contact.submit);
