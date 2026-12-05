import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  CommandId,
  g3codeBotThreadId,
  ORCHESTRATION_V2_WS_METHODS,
  resolveProjectProviderInstanceEnabled,
  type EnvironmentId,
  type G3CodeBotProfile,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { AsyncResult } from "effect/reactivity";
import { BotIcon, PencilIcon, PlusIcon } from "lucide-react";
import { type ChangeEvent, useId, useState } from "react";
import { T, useGT } from "gt-react";

import { connectionAtomRuntime } from "../../connection/runtime";
import { useScratchProject } from "../../hooks/useScratchProject";
import { newThreadId } from "../../lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../../providerInstances";
import {
  readEnvironmentProviders,
  useEnvironment,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { readThreadShell } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { CustomProjectIcon } from "../ProjectFavicon";
import { ProjectIconPickerDialog } from "../settings/ProjectIconPickerDialog";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { toastManager } from "../ui/toast";

const launchBotThread = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "g3code:bot-thread:launch",
  tag: ORCHESTRATION_V2_WS_METHODS.launchThread,
});

const defaultIcon: G3CodeBotProfile["icon"] = { kind: "lucide", name: "bot", color: "blue" };

function BotAvatar({ profile }: { profile: G3CodeBotProfile }) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const source = profile.avatar;
  return source && source !== failedImage ? (
    <img
      src={source}
      alt=""
      className="size-5 shrink-0 rounded-md bg-muted object-cover"
      onError={() => setFailedImage(source)}
    />
  ) : (
    <CustomProjectIcon icon={profile.icon} className="size-5 shrink-0" />
  );
}

async function readAvatar(file: File): Promise<string> {
  if (file.size > 10_000_000 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Unsupported avatar image");
  }
  const image = await createImageBitmap(file);
  try {
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Avatar rendering unavailable");
    const crop = Math.min(image.width, image.height);
    context.drawImage(
      image,
      (image.width - crop) / 2,
      (image.height - crop) / 2,
      crop,
      crop,
      0,
      0,
      size,
      size,
    );
    const result = canvas.toDataURL("image/webp", 0.75);
    if (result.length <= 12_000 && /^data:image\/(webp|png);base64,/.test(result)) return result;
    const jpeg = canvas.toDataURL("image/jpeg", 0.75);
    if (jpeg.length > 12_000 || !jpeg.startsWith("data:image/jpeg;base64,")) {
      throw new Error("Avatar encoding failed");
    }
    return jpeg;
  } finally {
    image.close();
  }
}

function BotEditor({
  profile,
  environmentId,
  primary,
  onClose,
}: {
  profile: G3CodeBotProfile | null;
  environmentId: EnvironmentId;
  primary: boolean;
  onClose: () => void;
}) {
  const gt = useGT();
  const formId = useId();
  const [id] = useState(() => profile?.id ?? newThreadId());
  const [name, setName] = useState(profile?.name ?? "");
  const [icon, setIcon] = useState(profile?.icon ?? defaultIcon);
  const [avatar, setAvatar] = useState(profile?.avatar ?? null);
  const [makePrimary, setMakePrimary] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const save = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: true });
  const draft = { id, name: name.trim(), icon, avatar };

  const setImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setPending(true);
    try {
      setAvatar(await readAvatar(file));
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Choose a PNG, JPEG, or WebP image under 10 MB.`,
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
    >
      <DialogPopup className="w-full sm:w-[25rem]">
        <DialogHeader>
          <DialogTitle>{profile ? gt`Edit bot` : gt`Add bot`}</DialogTitle>
          <DialogDescription>
            <T>Name your bot and choose how it appears above your projects.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id={formId}
            className="flex flex-col gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!draft.name || pending) return;
              setPending(true);
              try {
                const result = await save({
                  environmentId,
                  input: { patch: { upsertG3CodeBot: { profile: draft, makePrimary } } },
                });
                if (result && AsyncResult.isSuccess(result)) onClose();
              } finally {
                setPending(false);
              }
            }}
          >
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <T>Name</T>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={64}
                required
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <BotAvatar profile={draft} />
              <Button type="button" size="sm" variant="outline" onClick={() => setPickerOpen(true)}>
                <T>Choose icon</T>
              </Button>
              <Button
                size="sm"
                variant="outline"
                render={
                  <label>
                    <T>Upload image</T>
                    <input
                      className="sr-only"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={setImage}
                      disabled={pending}
                    />
                  </label>
                }
              />
            </div>
            {primary ? (
              <span className="text-sm text-muted-foreground">
                <T>Primary bot</T>
              </span>
            ) : (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={makePrimary}
                  onChange={(event) => setMakePrimary(event.target.checked)}
                />
                <T>Make primary</T>
              </label>
            )}
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button type="submit" form={formId} disabled={pending || !draft.name}>
            <T>Save</T>
          </Button>
        </DialogFooter>
        <ProjectIconPickerDialog
          current={icon}
          projectName={draft.name || gt`Bot`}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onSelect={(next) => {
            setIcon(next);
            setAvatar(null);
            setPickerOpen(false);
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}

export function SidebarBots({
  activeThread,
  onOpen,
}: {
  activeThread: ScopedThreadRef | null;
  onOpen: (thread: ScopedThreadRef) => Promise<void>;
}) {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const environment = useEnvironment(environmentId);
  const settingsAllowed = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const operateAllowed = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const { openScratchProject } = useScratchProject();
  const launch = useAtomCommand(launchBotThread, { reportFailure: true });
  const [editor, setEditor] = useState<{ profile: G3CodeBotProfile | null } | null>(null);
  const [opening, setOpening] = useState(false);
  const config = environment?.serverConfig;
  if (!environmentId || !config?.settings.g3codeBots) return null;
  const { profiles, primaryId } = config.settings.g3codeBots;
  const primary = profiles.find((profile) => profile.id === primaryId);
  const ordered = primary
    ? [primary, ...profiles.filter((profile) => profile.id !== primaryId)]
    : profiles;

  const openProfile = async (profile: G3CodeBotProfile) => {
    const ref = scopeThreadRef(environmentId, g3codeBotThreadId(profile.id));
    setOpening(true);
    try {
      if (!readThreadShell(ref)) {
        const project = await openScratchProject(environmentId, gt`Could not open bot`);
        if (!project) return;
        const settings = config.settings;
        const providers = readEnvironmentProviders(environmentId) ?? [];
        const configuredDefault = resolveProjectSettings(settings, project.id, project).settings
          .defaultModelSelection;
        const { selection } = resolveNewThreadModelSelection({
          defaultSelection:
            configuredDefault &&
            resolveProjectProviderInstanceEnabled(
              settings,
              project.id,
              configuredDefault.instanceId,
            )
              ? configuredDefault
              : resolveProjectDefaultProviderModelSelection(providers, settings, project.id),
          fallbackSelection: settings.fallbackModelSelection ?? null,
          providers,
          settings,
          projectId: project.id,
          now: Date.now(),
        });
        if (!selection) {
          toastManager.add({ type: "error", title: gt`Connect a provider to open this bot.` });
          return;
        }
        const result = await launch({
          environmentId,
          input: {
            commandId: CommandId.make(`open-g3code-bot:${profile.id}`),
            threadId: ref.threadId,
            projectId: project.id,
            title: profile.name,
            modelSelection: selection,
            runtimeMode: "approval-required",
            interactionMode: "default",
            workspaceStrategy: { type: "root" },
          },
        });
        if (!result || !AsyncResult.isSuccess(result)) return;
      }
      await onOpen(ref);
    } finally {
      setOpening(false);
    }
  };

  if (!settingsAllowed && ordered.length === 0) return null;
  return (
    <div className="mb-2 border-b border-sidebar-border pb-2">
      <SidebarMenu aria-label={gt`Bots`}>
        {ordered.map((profile) => (
          <SidebarMenuItem key={profile.id} className="flex items-center">
            <SidebarMenuButton
              isActive={
                activeThread?.environmentId === environmentId &&
                activeThread.threadId === g3codeBotThreadId(profile.id)
              }
              onClick={() => void openProfile(profile)}
              disabled={opening || !operateAllowed}
            >
              <BotAvatar profile={profile} />
              <span className="min-w-0 flex-1 truncate">{profile.name}</span>
              {profile.id === primaryId && (
                <span className="text-xs text-muted-foreground">
                  <T>Primary</T>
                </span>
              )}
            </SidebarMenuButton>
            {settingsAllowed && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="shrink-0"
                aria-label={gt`Edit bot`}
                onClick={() => setEditor({ profile })}
              >
                <PencilIcon aria-hidden />
              </Button>
            )}
          </SidebarMenuItem>
        ))}
        {settingsAllowed && (
          <SidebarMenuItem>
            <SidebarMenuButton onClick={() => setEditor({ profile: null })}>
              {ordered.length ? <PlusIcon aria-hidden /> : <BotIcon aria-hidden />}
              <T>Add bot</T>
            </SidebarMenuButton>
          </SidebarMenuItem>
        )}
      </SidebarMenu>
      {editor && (
        <BotEditor
          profile={editor.profile}
          environmentId={environmentId}
          primary={primaryId === null || editor.profile?.id === primaryId}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  );
}
