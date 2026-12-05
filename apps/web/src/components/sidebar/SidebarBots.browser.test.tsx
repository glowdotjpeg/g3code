import {
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  g3codeBotThreadId,
  ProjectId,
  ProviderInstanceId,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { SidebarBots } from "./SidebarBots";

import "~/index.css";

const { bots, save, readThreadShell, openScratchProject } = vi.hoisted(() => ({
  bots: [
    {
      id: "00000000-0000-4000-8000-000000000001",
      name: "Scout",
      icon: { kind: "emoji", emoji: "🧭" },
      avatar: null,
    },
    {
      id: "00000000-0000-4000-8000-000000000002",
      name: "Atlas",
      icon: { kind: "emoji", emoji: "🌐" },
      avatar: null,
    },
  ],
  save: vi.fn(async () => ({ _tag: "Success" })),
  readThreadShell: vi.fn(),
  openScratchProject: vi.fn(),
}));

const projectId = ProjectId.make("scratch");
const projectDefault = { instanceId: ProviderInstanceId.make("codex"), model: "project-model" };
const environmentDefault = {
  instanceId: ProviderInstanceId.make("claudeAgent"),
  model: "environment-model",
};

vi.mock("../../state/environments", async (original) => ({
  ...(await original<typeof import("../../state/environments")>()),
  usePrimaryEnvironmentId: () => "home",
  readEnvironmentProviders: () => [],
  useEnvironment: () => ({
    serverConfig: {
      settings: {
        ...DEFAULT_SERVER_SETTINGS,
        defaultModelSelection: environmentDefault,
        projectSettingsOverrides: { [projectId]: { defaultModelSelection: projectDefault } },
        g3codeBots: { profiles: bots, primaryId: bots[1]!.id },
      },
    },
  }),
}));
vi.mock("../../state/entities", async (original) => ({
  ...(await original<typeof import("../../state/entities")>()),
  readThreadShell,
}));
vi.mock("../../state/session", async (original) => ({
  ...(await original<typeof import("../../state/session")>()),
  useEnvironmentScope: () => true,
}));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => save }));
vi.mock("../../hooks/useScratchProject", () => ({
  useScratchProject: () => ({ openScratchProject }),
}));

it("lists the primary first, opens its chat, and saves changes for another bot", async () => {
  save.mockClear();
  readThreadShell.mockReturnValue({});
  const onOpen = vi.fn(async () => {});
  await using _screen = await render(
    <SidebarProvider>
      <SidebarBots activeThread={null} onOpen={onOpen} />
    </SidebarProvider>,
  );

  const rows = page.getByRole("list", { name: "Bots" }).getByRole("listitem");
  await expect.element(rows.nth(0).getByText("Atlas", { exact: true })).toBeVisible();
  await userEvent.click(rows.nth(0).getByRole("button", { name: /Atlas/ }));
  expect(onOpen).toHaveBeenCalledWith({
    environmentId: EnvironmentId.make("home"),
    threadId: g3codeBotThreadId(bots[1]!.id),
  });

  await userEvent.click(rows.nth(1).getByRole("button", { name: "Edit bot" }));
  await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "Field notes");
  await userEvent.click(page.getByRole("checkbox", { name: "Make primary" }));
  await userEvent.click(page.getByRole("button", { name: "Save", exact: true }));
  expect(save).toHaveBeenCalledWith({
    environmentId: "home",
    input: {
      patch: {
        upsertG3CodeBot: { profile: { ...bots[0], name: "Field notes" }, makePrimary: true },
      },
    },
  });
});

it("opens a new bot chat with the scratch project's model default", async () => {
  save.mockClear();
  readThreadShell.mockReturnValue(null);
  openScratchProject.mockResolvedValue({ id: projectId });
  await using _screen = await render(
    <SidebarProvider>
      <SidebarBots activeThread={null} onOpen={async () => {}} />
    </SidebarProvider>,
  );

  await userEvent.click(page.getByRole("button", { name: /Atlas/ }));
  await vi.waitFor(() => {
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ modelSelection: projectDefault }),
      }),
    );
  });
});
