import { keyworkProfile, type ProductProfile } from "@keywork-app/product";
import { app, type BrowserWindow, dialog, type MessageBoxOptions } from "electron";
import {
  answerNodeRefusal,
  type ConsentCard,
  type FailureCard,
  type NodeConsentSeams,
  type NodeOffer,
  type NodeUpgrade,
  offerNodeAtFirstRun,
  restartAnOlderNode,
} from "./node-consent.ts";
import { localConsentSeams } from "./node-seams.ts";
import type { ContractMismatch, ServeFailure } from "./serve-process.ts";
import { bundledBinary } from "./system.ts";

export function prepareSharedRuntime(
  profile: ProductProfile = keyworkProfile,
  parent: BrowserWindow | null = null,
): Promise<NodeOffer> {
  return offerNodeAtFirstRun(nodeSeams(parent, undefined, profile));
}

export function retrySharedRuntime(
  profile: ProductProfile = keyworkProfile,
  parent: BrowserWindow | null = null,
): Promise<NodeOffer> {
  return offerNodeAtFirstRun(nodeSeams(parent, undefined, profile), { reconsiderDecline: true });
}

export function offerTheNode(
  parent: BrowserWindow,
  folder: string | undefined,
  profile: ProductProfile = keyworkProfile,
): Promise<NodeOffer> {
  return offerNodeAtFirstRun(nodeSeams(parent, folder, profile));
}

export function restartTheNodeIfOlder(
  profile: ProductProfile = keyworkProfile,
): Promise<NodeUpgrade> {
  return restartAnOlderNode(nodeSeams(null, undefined, profile));
}

export function answerTheNodeRefusal(
  parent: BrowserWindow | null,
  failure: ContractMismatch,
  profile: ProductProfile = keyworkProfile,
): Promise<ServeFailure> {
  return answerNodeRefusal(nodeSeams(parent, undefined, profile), failure);
}

function nodeSeams(
  parent: BrowserWindow | null,
  folder: string | undefined,
  profile: ProductProfile,
): NodeConsentSeams {
  return localConsentSeams({
    profile,
    userData: app.getPath("userData"),
    sidecar: bundledBinary(process.resourcesPath),
    folder,
    ask: async (card) => (await showBox(parent, consentBox(card))).response === 0,
    tell: async (card) => {
      await showBox(parent, failureBox(card));
    },
  });
}

function consentBox(card: ConsentCard): MessageBoxOptions {
  return {
    type: "question",
    title: card.title,
    message: card.message,
    detail: card.detail,
    buttons: [card.install, card.decline],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
}

function failureBox(card: FailureCard): MessageBoxOptions {
  return { type: "warning", title: card.title, message: card.message, detail: card.detail };
}

function showBox(parent: BrowserWindow | null, options: MessageBoxOptions) {
  return parent === null || parent.isDestroyed()
    ? dialog.showMessageBox(options)
    : dialog.showMessageBox(parent, options);
}
