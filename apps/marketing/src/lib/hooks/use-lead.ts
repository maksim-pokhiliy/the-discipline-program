"use client";

import { type CreateLeadSubmissionRequest } from "@repo/contracts/cms/contact";

import { api } from "../api";

import { type Submission, useSubmission } from "./use-submission";

export const useSubmitLead = (): Submission<CreateLeadSubmissionRequest> =>
  useSubmission(api.lead.submit);
