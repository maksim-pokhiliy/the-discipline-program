import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { PlusRowButton } from "@repo/ui";

import { StoryPage, StorySection } from "../story-layout";

const COMPONENT_DESCRIPTION = [
  "Add-row button: a tiny text button whose label starts with a literal `+ `.",
  "Composite-encapsulated Button — size tiny, variant text, aligned flex-start. In the theme's Button override, size tiny sets 10px 700 0.08em, the root override sets uppercase, and the tiny text variant sets text.secondary, primary on hover.",
  "Introduced in C7 for the Plan Editor add-session / add-block / add-schema actions.",
].join(" ");

const ADD_LABELS = ["Add session", "Add block", "Add schema"] as const;

const noop = (): void => undefined;

const meta = {
  title: "Composites/PlusRowButton",
  component: PlusRowButton,
  args: {
    label: "Add session",
    onClick: noop,
  },
  parameters: {
    docs: {
      description: {
        component: COMPONENT_DESCRIPTION,
      },
    },
  },
} satisfies Meta<typeof PlusRowButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Gallery: Story = {
  render: () => (
    <StoryPage>
      <StorySection title="plan-editor add-row buttons — C7">
        {ADD_LABELS.map((label) => (
          <PlusRowButton key={label} label={label} onClick={noop} />
        ))}
      </StorySection>
    </StoryPage>
  ),
};

export const Disabled: Story = {
  render: () => (
    <StoryPage>
      <StorySection title="disabled state — pending mutation">
        <PlusRowButton label="Add session" onClick={noop} disabled />
      </StorySection>
    </StoryPage>
  ),
};
