import { createSignal } from "solid-js";
import type { SelectedModel } from "../model-setup/inventory.ts";
import type { Onboarding, Verb } from "./onboarding.ts";

export interface OpenConversation {
  readonly title: string;
  readonly owner?: string | undefined;
  readonly current: SelectedModel | undefined;
  change(reference: string): Promise<string | undefined>;
}

export function createOnboardingController() {
  const [requested, setRequested] = createSignal(false);
  const [active, setActive] = createSignal<Onboarding>();
  const [card, setCard] = createSignal<HTMLElement>();
  const [connection, setConnection] = createSignal<{
    workspace: string;
    use?: ((reference: string) => Promise<void>) | undefined;
    conversation?: OpenConversation | undefined;
  }>();
  return {
    connection,
    connect: (workspace: string, use?: (reference: string) => Promise<void>): void => {
      setConnection({ workspace, use });
    },
    conversationModel: (workspace: string, conversation: OpenConversation): void => {
      setConnection({ workspace, conversation });
    },
    closeConnection: (): void => {
      setConnection(undefined);
    },
    requested,
    request: () => setRequested(true),
    clearRequest: () => setRequested(false),
    active,
    bind: (onboarding: Onboarding): (() => void) => {
      setActive(onboarding);
      return () => setActive((current) => (current === onboarding ? undefined : current));
    },
    card,
    bindCard: (root: HTMLElement): (() => void) => {
      setCard(root);
      return () => setCard((current) => (current === root ? undefined : current));
    },
    take: (action: string): boolean => {
      const staged = active();
      if (staged === undefined) return false;
      const verb = steadVerbs[action];
      if (verb !== undefined) staged.act(verb);
      return true;
    },
  };
}

export type OnboardingController = ReturnType<typeof createOnboardingController>;

export const steadVerbs: Readonly<Record<string, Verb>> = {
  "stead.open": "accept",
  "stead.back": "leave",
  "stead.up": "up",
  "stead.down": "down",
  "stead.turn-left": "previous",
  "stead.turn-right": "next",
};
