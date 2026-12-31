import { onCleanup, onMount, Show } from "solid-js";
import type { HostPort } from "../host/port.ts";
import type { OnboardingController } from "../onboarding/controller.ts";
import { useKeyboardScope } from "../shell/keyboard-claim.ts";
import { ModelSetup } from "./index.tsx";

export function ModelSetupDialog(props: {
  controller: OnboardingController;
  host: HostPort;
  retry?: (() => void) | undefined;
}) {
  const keyboard = useKeyboardScope();
  const close = props.controller.closeConnection;
  return (
    <Show when={props.controller.connection()} keyed>
      {(request) => {
        let dialog!: HTMLDialogElement;
        const conversation = request.conversation !== undefined || request.use !== undefined;
        const heading = request.conversation?.title ?? "connect a model";
        onMount(() => {
          dialog.showModal();
          if (keyboard) onCleanup(keyboard.claim(dialog));
          onCleanup(() => {
            dialog.close();
            if (request.conversation) keyboard?.returnHome();
          });
        });
        return (
          <dialog
            ref={dialog}
            class="kw-model-dialog"
            aria-label={request.conversation ? `model for ${heading}` : heading}
            data-keys-owned
            onCancel={close}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.isComposing) return;
              event.preventDefault();
              close();
            }}
          >
            <ModelSetup
              host={props.host}
              workspace={request.workspace}
              inAppOnly
              scope={conversation ? "conversation" : "project"}
              heading={heading}
              conversation={request.conversation}
              continueLabel={conversation ? "open conversation" : "open it again"}
              exploreLabel="not now"
              onExplore={close}
              onContinue={async (selected) => {
                await request.use?.(`${selected.provider}/${selected.model}`);
                if (props.controller.connection() !== request) return;
                close();
                if (!conversation) props.retry?.();
              }}
            />
          </dialog>
        );
      }}
    </Show>
  );
}
