import { Action, ActionPanel, Form, Icon, Keyboard, useNavigation } from "@raycast/api";
import { showFailureToast, useCachedPromise } from "@raycast/utils";
import { useState } from "react";
import { StepForm } from "./components/StepForm";
import type { ChannelMessage, Preset, Step, TransportAction } from "./core/model";
import { loadStore, upsertPreset } from "./storage";

/**
 * Create Preset (SPEC §6), also reused to edit: `preset` is undefined when creating and the
 * existing preset when editing, so Search Presets' edit action can push this same view. Steps are
 * append-only — new ones go at the end and there is no reordering (SPEC §6) — held in component
 * state so the per-step editor (StepForm, next segment) can add and remove without a round-trip
 * through storage.
 */
export default function Command({ preset }: { preset?: Preset }) {
  const { pop } = useNavigation();

  // StepForm needs the saved devices for its device dropdown. Load them here, once, and pass them
  // down rather than reading the store again inside each pushed sub-form.
  const { data: devices = [], isLoading } = useCachedPromise(async () => (await loadStore()).devices);

  const [name, setName] = useState(preset?.name ?? "");
  const [tags, setTags] = useState<string[]>(preset?.tags ?? []);
  const [steps, setSteps] = useState<Step[]>(preset?.steps ?? []);
  const [nameError, setNameError] = useState<string>();

  // Append-only: new steps land at the end, matching SPEC §6's "no reordering" rule.
  function addStep(step: Step) {
    setSteps((current) => [...current, step]);
  }

  function deleteStep(index: number) {
    setSteps((current) => current.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setNameError("Give the preset a name");
      return;
    }

    const next: Preset = {
      id: preset?.id ?? crypto.randomUUID(),
      name: trimmedName,
      tags,
      pinned: preset?.pinned ?? false,
      steps,
    };

    try {
      await upsertPreset(next);
    } catch (error) {
      await showFailureToast(error, { title: "Could not save preset" });
      return;
    }

    pop();
  }

  return (
    <Form
      isLoading={isLoading}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={preset ? "Save Preset" : "Create Preset"}
            icon={Icon.Check}
            onSubmit={handleSubmit}
          />
          <Action.Push
            title="Add Step"
            icon={Icon.Plus}
            shortcut={Keyboard.Shortcut.Common.New}
            target={<StepForm devices={devices} onSubmit={addStep} />}
          />
          {steps.length > 0 && (
            <Action
              title="Delete Last Step"
              icon={Icon.Trash}
              style={Action.Style.Destructive}
              shortcut={{ modifiers: ["cmd", "shift"], key: "backspace" }}
              onAction={() => deleteStep(steps.length - 1)}
            />
          )}
        </ActionPanel>
      }
    >
      <Form.TextField
        id="name"
        title="Name"
        placeholder="Verse"
        value={name}
        error={nameError}
        onChange={(value) => {
          setName(value);
          if (nameError) setNameError(undefined);
        }}
      />
      <Form.TagPicker id="tags" title="Tags" value={tags} onChange={setTags}>
        {tags.map((tag) => (
          <Form.TagPicker.Item key={tag} value={tag} title={tag} />
        ))}
      </Form.TagPicker>
      <Form.Separator />
      <Form.Description
        title="Steps"
        text={steps.length === 0 ? "No steps yet. Use Add Step." : steps.map(describeStep).join("\n")}
      />
    </Form>
  );
}

/** A one-line, read-only summary of a step for the form. The full editor lands in the next segment. */
function describeStep(step: Step, index: number): string {
  const number = index + 1;
  switch (step.type) {
    case "message":
      return `${number}. ${describeMessage(step.message)}`;
    case "transport":
      return `${number}. Transport ${describeTransportAction(step.action)}`;
    case "raw":
      return `${number}. Raw ${step.hex}`;
    case "wait":
      return `${number}. Wait ${step.ms} ms`;
  }
}

function describeMessage(message: ChannelMessage): string {
  switch (message.type) {
    case "cc":
      return `CC ${message.controller} = ${message.value}`;
    case "note":
      return `Note ${message.note} vel ${message.velocity} for ${message.durationMs} ms`;
    case "program":
      return `Program ${message.program}${message.bank === undefined ? "" : ` bank ${message.bank}`}`;
  }
}

function describeTransportAction(action: TransportAction): string {
  return action.charAt(0).toUpperCase() + action.slice(1);
}
