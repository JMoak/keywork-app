import type { ServerFeed } from "@keywork-app/client";
import type { ModelsReport } from "@keywork-app/protocol";
import { modelsChangedIn } from "../shell/models.ts";
import { introductionFrame } from "./introduction.ts";
import { type CloudStanding, introductionOf, reachOf } from "./models.ts";
import {
  type AwaitedIntroduction,
  type OnboardingStorage,
  onboardingStorageKey,
  rememberedOnboarding,
  rememberOnboarding,
} from "./onboarding.ts";

export interface IntroductionSeams {
  readonly workspace: string;
  readonly storage: OnboardingStorage | undefined;
  readonly feed: Pick<ServerFeed, "subscribe">;
  models(): Promise<ModelsReport | undefined>;
  cloud(): CloudStanding;
  inject(session: string, text: string, creature: string): Promise<unknown>;
  open(session: string): void;
}

export function followIntroductions(seams: IntroductionSeams): () => void {
  let introducing = false;
  const introduce = async (): Promise<void> => {
    if (introducing || awaited(seams).length === 0) return;
    introducing = true;
    try {
      await introduceThoseAwaiting(seams);
    } finally {
      introducing = false;
    }
  };
  void introduce();
  return seams.feed.subscribe((batch) => {
    if (modelsChangedIn(batch)) void introduce();
  });
}

export async function introduceThoseAwaiting(seams: IntroductionSeams): Promise<void> {
  const report = await seams.models();
  if (report === undefined || !someModelAnswers(report, seams.cloud())) return;
  for (const waiting of awaited(seams)) {
    forget(seams, waiting);
    try {
      await seams.inject(waiting.session, introductionOfCreature(seams, waiting), waiting.slug);
      seams.open(waiting.session);
    } catch {
      awaitAgain(seams, waiting);
    }
  }
}

export function someModelAnswers(report: ModelsReport, cloud: CloudStanding): boolean {
  const reach = reachOf({ status: 200, body: report }, cloud);
  return introductionOf(reach, "inherit").kind === "promised";
}

function introductionOfCreature(seams: IntroductionSeams, waiting: AwaitedIntroduction): string {
  return introductionFrame({ name: waiting.name, workspace: seams.workspace });
}

function awaited(seams: IntroductionSeams): readonly AwaitedIntroduction[] {
  return rememberedOnboarding(seams.storage, keyOf(seams)).awaiting ?? [];
}

function forget(seams: IntroductionSeams, introduced: AwaitedIntroduction): void {
  keep(
    seams,
    awaited(seams).filter((each) => each.slug !== introduced.slug),
  );
}

function awaitAgain(seams: IntroductionSeams, waiting: AwaitedIntroduction): void {
  keep(seams, [...awaited(seams).filter((each) => each.slug !== waiting.slug), waiting]);
}

function keep(seams: IntroductionSeams, awaiting: readonly AwaitedIntroduction[]): void {
  const key = keyOf(seams);
  rememberOnboarding(seams.storage, key, { ...rememberedOnboarding(seams.storage, key), awaiting });
}

function keyOf(seams: IntroductionSeams): string {
  return onboardingStorageKey(seams.workspace);
}
