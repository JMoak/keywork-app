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
        onMount(() => {
          dialog.showModal();
          if (keyboard) onCleanup(keyboard.claim(dialog));
          onCleanup(() => dialog.close());
        });
        return (
          <dialog
            ref={dialog}
            class="kw-model-dialog"
            aria-label="connect a model"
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
              scope={request.use ? "conversation" : "project"}
              heading="connect a model"
              continueLabel={request.use ? "open conversation" : "open it again"}
              exploreLabel="not now"
              onExplore={close}
              onContinue={async (selected) => {
                if (request.use) await request.use(`${selected.provider}/${selected.model}`);
                if (props.controller.connection() !== request) return;
                close();
                if (!request.use) props.retry?.();
              }}
            />
          </dialog>
        );
      }}
    </Show>
  );
}
