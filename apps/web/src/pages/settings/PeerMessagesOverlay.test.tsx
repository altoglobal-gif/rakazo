// @vitest-environment jsdom

import { deferred, flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import type { MockInstance } from "vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ messages: vi.fn() }));
vi.mock("../../lib/query/rpc", () => {
  const client = { threads: api };
  return {
    rpc: client,
    rpcForSpace: () => client,
    createSpaceRpc: () => client,
    selectedSpaceId: () => null,
  };
});
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray) => parts.join("");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});
vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => <p>{children}</p>,
}));
vi.mock("@rakazo/ui-web", async () => {
  const dialog = await import("@rakazo/ui-web/components/ui/dialog");
  return {
    BotAvatar: () => null,
    Button: ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) => (
      <button type="button" {...props}>
        {children}
      </button>
    ),
    Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
    ...dialog,
    Spinner: () => null,
    cn: (...parts: unknown[]) => parts.filter(Boolean).join(" "),
  };
});

vi.mock("../shell/chat/message-cards", () => ({
  ArtifactImage: () => null,
  ChartBlockView: ({ name }: { name: string }) => <div data-testid="peer-chart">{name}</div>,
}));
vi.mock("../shell/chat/products-block", () => ({
  ProductsBlockView: ({ items }: { items: { title: string }[] }) => (
    <div data-testid="peer-products">{items[0]?.title}</div>
  ),
}));
vi.mock("../../components/pages/PageBlockCard", () => ({
  PageBlockCard: ({
    block,
    updated,
    onOpen,
  }: {
    block: { title: string };
    updated: boolean;
    onOpen?: () => void;
  }) => (
    <button type="button" onClick={onOpen} data-testid="peer-page" data-updated={updated}>
      {block.title}
    </button>
  ),
}));

import { spaceQueries } from "../../lib/query/query";
import { PeerMessagesOverlay } from "./PeerMessagesOverlay";

let scrollHeight: MockInstance<() => number>;
let clientHeight: MockInstance<() => number>;
beforeEach(() => {
  scrollHeight = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get");
  clientHeight = vi.spyOn(HTMLElement.prototype, "clientHeight", "get");
});

let root: Root | undefined;
let queryClient: QueryClient | undefined;

afterEach(() => {
  act(() => root?.unmount());
  queryClient?.clear();
  document.body.innerHTML = "";
  api.messages.mockReset();
});

function exchange(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `message-${index}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    blocks: [
      { kind: "bot_message_sent", toBotId: "peer", toBotName: "Researcher", text: `note ${index}` },
    ],
  }));
}

async function open(onClose = () => undefined, cachedHistory?: ReturnType<typeof exchange>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient = client;
  if (cachedHistory) {
    const queries = spaceQueries(null, null);
    client.setQueryData(
      [
        ...queries.threads.messages.queryKey({ input: { botId: "chief", includePeerRuns: true } }),
        "peer-history",
      ],
      cachedHistory,
    );
  }
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <PeerMessagesOverlay
          botId="chief"
          botName="Chief"
          botColor="blue"
          peerBotId="peer"
          peerBotName="Researcher"
          peerBotColor="green"
          onClose={onClose}
        />
      </QueryClientProvider>,
    ),
  );
  await settle();
  const transcript = document.querySelector<HTMLElement>(
    '[data-testid="peer-conversation-transcript"]',
  );
  if (!transcript) throw new Error("transcript did not render");
  return { transcript, client };
}

async function settle() {
  await act(flush);
}

async function scrollTo(transcript: HTMLElement, top: number) {
  transcript.scrollTop = top;
  await act(async () => transcript.dispatchEvent(new Event("scroll")));
}

async function refreshWithNewMessage(client: QueryClient) {
  scrollHeight.mockReturnValue(5_200);
  api.messages.mockResolvedValue({ messages: exchange(41), olderCursor: null });
  await act(async () => client.refetchQueries());
  await settle();
}

it("opens a long exchange at its latest message", async () => {
  scrollHeight.mockReturnValue(5_000);
  clientHeight.mockReturnValue(600);
  api.messages.mockResolvedValue({ messages: exchange(40), olderCursor: null });

  const { transcript } = await open();

  expect(transcript.textContent).toContain("note 39");
  expect(transcript.scrollTop).toBe(5_000);
});

it("opens a cached long exchange at its latest message", async () => {
  scrollHeight.mockReturnValue(5_000);
  clientHeight.mockReturnValue(600);
  api.messages.mockReturnValue(deferred().promise);

  const { transcript } = await open(undefined, exchange(40));

  expect(transcript.textContent).toContain("note 39");
  expect(transcript.scrollTop).toBe(5_000);
});

it("follows a refresh only while the reader is at the latest message", async () => {
  scrollHeight.mockReturnValue(5_000);
  clientHeight.mockReturnValue(600);
  api.messages.mockResolvedValue({ messages: exchange(40), olderCursor: null });
  const atEnd = await open();
  await scrollTo(atEnd.transcript, 4_400);

  await refreshWithNewMessage(atEnd.client);

  expect(atEnd.transcript.textContent).toContain("note 40");
  expect(atEnd.transcript.scrollTop).toBe(5_200);

  act(() => root?.unmount());
  scrollHeight.mockReturnValue(5_000);
  api.messages.mockResolvedValue({ messages: exchange(40), olderCursor: null });
  const scrolledUp = await open();
  await scrollTo(scrolledUp.transcript, 1_000);

  await refreshWithNewMessage(scrolledUp.client);

  expect(scrolledUp.transcript.textContent).toContain("note 40");
  expect(scrolledUp.transcript.scrollTop).toBe(1_000);
});

it("shows chart-only, products-only and page-only replies and marks older page cards", async () => {
  api.messages.mockResolvedValue({
    messages: [
      {
        id: "wake",
        role: "bot",
        runId: "run",
        createdAt: "1",
        blocks: [
          {
            kind: "bot_message_received",
            fromBotId: "peer",
            fromBotName: "Peer",
            text: "Please report",
          },
        ],
      },
      {
        id: "chart",
        role: "bot",
        runId: "run",
        createdAt: "2",
        blocks: [{ kind: "chart", name: "Daily chart", spec: {}, data: [] }],
      },
      {
        id: "products",
        role: "bot",
        runId: "run",
        createdAt: "2",
        blocks: [
          {
            kind: "products",
            items: [{ title: "Kettle", images: ["https://images.example.test/photo.png"] }],
          },
        ],
      },
      {
        id: "page1",
        role: "bot",
        runId: "run",
        createdAt: "3",
        blocks: [{ kind: "page", pageId: "page", title: "Old page", version: 1 }],
      },
      {
        id: "page2",
        role: "bot",
        runId: "run",
        createdAt: "4",
        blocks: [
          { kind: "text", text: "Latest report" },
          { kind: "page", pageId: "page", title: "New page", version: 2 },
        ],
      },
    ],
    olderCursor: null,
  });
  const close = vi.fn();
  const { transcript } = await open(close);
  act(() => transcript.querySelector<HTMLButtonElement>('[data-testid="peer-page"]')?.click());
  expect(close).toHaveBeenCalledOnce();
  expect(transcript.querySelector('[data-testid="peer-chart"]')?.textContent).toBe("Daily chart");
  expect(transcript.querySelector('[data-testid="peer-products"]')?.textContent).toBe("Kettle");
  expect(
    [...transcript.querySelectorAll('[data-testid="peer-page"]')].map((node) => [
      node.textContent,
      node.getAttribute("data-updated"),
    ]),
  ).toEqual([
    ["Old page", "true"],
    ["New page", "false"],
  ]);
  expect(transcript.textContent).toContain("Latest report");
});

it("shows time separators across the exchange", async () => {
  scrollHeight.mockReturnValue(5_000);
  clientHeight.mockReturnValue(600);
  api.messages.mockResolvedValue({
    messages: [
      {
        id: "m-1",
        createdAt: "2026-01-01T00:00:00.000Z",
        blocks: [
          { kind: "bot_message_sent", toBotId: "peer", toBotName: "Researcher", text: "first" },
        ],
      },
      {
        id: "m-2",
        createdAt: "2026-01-01T00:30:00.000Z",
        blocks: [
          { kind: "bot_message_sent", toBotId: "peer", toBotName: "Researcher", text: "later" },
        ],
      },
    ],
    olderCursor: null,
  });

  const { transcript } = await open();

  expect(transcript.querySelectorAll('[data-testid="time-separator"]')).toHaveLength(2);
});

it("reveals Jump to latest when scrolled up and snaps back on click", async () => {
  scrollHeight.mockReturnValue(5_000);
  clientHeight.mockReturnValue(600);
  api.messages.mockResolvedValue({ messages: exchange(40), olderCursor: null });

  const { transcript } = await open();
  const jump = document.querySelector<HTMLButtonElement>('button[aria-label="Jump to latest"]');
  expect(jump?.getAttribute("aria-hidden")).toBe("true");

  await scrollTo(transcript, 1_000);
  expect(jump?.getAttribute("aria-hidden")).toBe("false");

  act(() => jump?.click());
  expect(transcript.scrollTop).toBe(5_000);
  expect(jump?.getAttribute("aria-hidden")).toBe("true");
});

it("counts matches and steps through them without hiding the rest of the exchange", async () => {
  scrollHeight.mockReturnValue(5_000);
  clientHeight.mockReturnValue(600);
  const originalRect = Range.prototype.getBoundingClientRect;
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 120, 40, 20);
  try {
    api.messages.mockResolvedValue({ messages: exchange(5), olderCursor: null });

    await open();
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Find in chat"]');
    expect(input).not.toBeNull();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

    act(() => {
      setValue?.call(input, "note");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("1/5");
    expect(document.body.textContent).toContain("note 0");
    expect(document.body.textContent).toContain("note 4");

    const next = document.querySelector<HTMLButtonElement>('button[aria-label="Next match"]');
    const prev = document.querySelector<HTMLButtonElement>('button[aria-label="Previous match"]');
    act(() => next?.click());
    expect(document.body.textContent).toContain("2/5");
    act(() => prev?.click());
    expect(document.body.textContent).toContain("1/5");

    act(() => {
      setValue?.call(input, "no-such-topic");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("No matches");
  } finally {
    Range.prototype.getBoundingClientRect = originalRect;
  }
});
