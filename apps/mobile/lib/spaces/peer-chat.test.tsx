// @vitest-environment jsdom

import { flush } from "@rakazo/core/test-async";
import type { ReactNode, Ref } from "react";
import { act, createElement, useEffect, useImperativeHandle } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import PeerChat from "../../app/peer-chat";
import { queryClient } from "../query/query";

const { rpc, back, scrollToEnd, scrollTo, scrollProps } = vi.hoisted(() => ({
  rpc: vi.fn(),
  back: vi.fn(),
  scrollToEnd: vi.fn(),
  scrollTo: vi.fn(),
  scrollProps: {
    current: {} as {
      onLayout?: () => void;
      onContentSizeChange?: () => void;
      onScrollBeginDrag?: () => void;
      onScroll?: (event: {
        nativeEvent: {
          contentOffset: { y: number };
          layoutMeasurement: { height: number };
          contentSize: { height: number };
        };
      }) => void;
    },
  },
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../i18n/i18n", () => ({ useDateLocale: () => "en-US" }));
vi.mock("../../components/thread/thread-list-controls", () => ({
  JumpToLatestButton: ({ onPress }: { onPress: () => void }) =>
    createElement("button", { type: "button", "aria-label": "Jump to latest", onClick: onPress }),
}));

vi.mock("../pages/page-card-detail", () => ({ useChatOnScreen: vi.fn() }));
vi.mock("../pages/page-card", async () => {
  const { createContext, useContext } = await import("react");
  const NewestPageCards = createContext(new Map<string, string>());
  return {
    NewestPageCards,
    PageCard: ({
      block,
      messageId,
    }: {
      block: { title: string; pageId: string; version: number };
      messageId: string;
    }) =>
      createElement(
        "div",
        {
          "data-testid": "peer-page",
          "data-updated":
            useContext(NewestPageCards).get(block.pageId) !== `${messageId}:${block.version}`,
        },
        block.title,
      ),
  };
});
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, label),
}));
vi.mock("../../components/native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../../components/media/inline-image-attachment", () => ({
  InlineImageAttachment: () => null,
}));
vi.mock("../artifacts/artifact-open", () => ({ openMobileArtifact: vi.fn() }));
vi.mock("../api/api", () => ({
  rpc,
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-1",
  captureApiRequestContext: async () => ({
    apiBase: "https://app.example.test",
    sessionGeneration: 1,
    headers: { "x-rakazo-space-id": "space-1" },
  }),
}));
vi.mock("../platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("../appearance/appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("../native/native", () => ({
  native: {},
  useResolvedAppearance: () => "light",
  useThemedStyles: (createStyles: () => unknown) => createStyles(),
}));
vi.mock("../../components/native/glass-title", () => ({ glassHeaderOptions: () => ({}) }));
vi.mock("@rakazo/chat-ui/native", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => createElement("p", null, children),
}));
vi.mock("expo-router", () => ({
  Stack: {
    Screen: ({
      options,
    }: {
      options: {
        headerTitle: () => ReactNode;
        headerLeft: () => ReactNode;
        headerTitleAlign?: string;
      };
    }) =>
      createElement(
        "header",
        { "data-title-align": options.headerTitleAlign },
        options.headerTitle(),
        options.headerLeft(),
      ),
  },
  useFocusEffect: (effect: () => (() => void) | undefined) => {
    useEffect(effect, [effect]);
  },
  useRouter: () => ({ back }),
  useLocalSearchParams: () => ({ botId: "chief", botName: "Chief", peerBotId: "peer" }),
}));
vi.mock("react-native", () => {
  const view = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
  return {
    StyleSheet: { create: (styles: unknown) => styles },
    ActivityIndicator: () => createElement("progress"),
    Pressable: ({
      children,
      onPress,
      accessibilityRole,
      accessibilityLabel,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      accessibilityRole?: string;
      accessibilityLabel?: string;
    }) =>
      createElement(
        "button",
        {
          type: "button",
          role: accessibilityRole,
          "aria-label": accessibilityLabel,
          onClick: onPress,
        },
        children,
      ),
    Text: view,
    TextInput: ({
      value,
      onChangeText,
      accessibilityLabel,
      placeholder,
    }: {
      value?: string;
      onChangeText?: (next: string) => void;
      accessibilityLabel?: string;
      placeholder?: string;
    }) =>
      createElement("input", {
        type: "search",
        "aria-label": accessibilityLabel,
        placeholder,
        value,
        onChange: (event: { target: { value: string } }) => onChangeText?.(event.target.value),
      }),
    View: ({
      children,
      onLayout,
    }: {
      children?: ReactNode;
      onLayout?: (event: { nativeEvent: { layout: { y: number } } }) => void;
    }) => {
      useEffect(() => {
        onLayout?.({ nativeEvent: { layout: { y: 400 } } });
      }, [onLayout]);
      return createElement("div", null, children);
    },
    ScrollView: ({
      ref,
      children,
      ...props
    }: {
      ref?: Ref<unknown>;
      children?: ReactNode;
      onLayout?: () => void;
      onContentSizeChange?: () => void;
      onScrollBeginDrag?: () => void;
      onScroll?: (event: {
        nativeEvent: {
          contentOffset: { y: number };
          layoutMeasurement: { height: number };
          contentSize: { height: number };
        };
      }) => void;
    }) => {
      useImperativeHandle(ref, () => ({ scrollToEnd, scrollTo }));
      scrollProps.current = props;
      return createElement("div", null, children);
    },
  };
});

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  queryClient.clear();
  document.body.innerHTML = "";
  rpc.mockReset();
  back.mockReset();
  scrollToEnd.mockReset();
  scrollTo.mockReset();
});

async function open(messages?: unknown[]) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rpc.mockResolvedValue({
    messages:
      messages ??
      Array.from({ length: 40 }, (_, index) => ({
        id: `message-${index}`,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
        blocks: [
          {
            kind: "bot_message_sent",
            toBotId: "peer",
            toBotName: "Researcher",
            text: `note ${index}`,
          },
        ],
      })),
    olderCursor: null,
  });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(PeerChat)));
  await act(flush);
  return container;
}

it("opens the exchange at its latest message", async () => {
  const screen = await open();
  expect(screen.textContent).toContain("note 39");

  act(() => scrollProps.current.onContentSizeChange?.());

  expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
});

it("leaves the position alone once the reader scrolls", async () => {
  await open();

  act(() => {
    scrollProps.current.onScrollBeginDrag?.();
    scrollProps.current.onContentSizeChange?.();
  });

  expect(scrollToEnd).not.toHaveBeenCalled();
});

it("names both bots in the header and closes the read-only chat", async () => {
  const screen = await open();
  expect(screen.textContent).toContain("Chief⇄Researcher");
  expect(screen.querySelector("header")?.dataset.titleAlign).toBe("center");
  const close = screen.querySelector<HTMLButtonElement>('header button[aria-label="Close"]');
  expect(close).not.toBeNull();
  expect(close?.getAttribute("role")).toBe("button");
  expect(close?.textContent).toBe("");
  act(() => close?.click());
  expect(back).toHaveBeenCalledOnce();
});

it("keeps rich replies visible using native pages and the chart and product text fallbacks", async () => {
  const screen = await open([
    {
      id: "wake",
      role: "bot",
      runId: "run",
      createdAt: "1",
      blocks: [
        { kind: "bot_message_received", fromBotId: "peer", fromBotName: "Peer", text: "Report" },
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
          items: [
            {
              title: "Kettle",
              price: "$32",
              store: "Shop",
              images: ["https://images.example.test/photo.png"],
            },
          ],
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
  ]);
  expect(screen.textContent).toContain("[chart: Daily chart]");
  expect(screen.textContent).toContain("Kettle: $32 (Shop)");
  expect(screen.textContent).toContain("Latest report");
  expect(
    [...screen.querySelectorAll('[data-testid="peer-page"]')].map((node) => [
      node.textContent,
      node.getAttribute("data-updated"),
    ]),
  ).toEqual([
    ["Old page", "true"],
    ["New page", "false"],
  ]);
});

it("cancels the page request once the history read is given up", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const signals: AbortSignal[] = [];
  rpc.mockImplementation(
    (_proc: string, _input: unknown, options: { signal: AbortSignal }) =>
      new Promise(() => {
        signals.push(options.signal);
      }),
  );
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(PeerChat)));
  await act(flush);
  expect(signals).toHaveLength(1);
  expect(signals[0]?.aborted).toBe(false);

  act(() => root?.unmount());
  root = undefined;
  await act(flush);

  expect(signals[0]?.aborted).toBe(true);
});

it("keeps the chat on screen when a later re-read fails", async () => {
  const screen = await open();
  expect(screen.textContent).toContain("note 39");

  rpc.mockRejectedValue(new Error("offline"));
  await act(async () => {
    await queryClient.refetchQueries();
  });
  await act(flush);

  expect(screen.textContent).toContain("note 39");
  expect(screen.textContent).not.toContain("Could not load this chat");
});

it("shows time separators across the exchange", async () => {
  const screen = await open();
  expect(screen.textContent).toContain("Jan 1");
});

it("snaps on layout and shows Jump to latest once scrolled up", async () => {
  const screen = await open();
  act(() => scrollProps.current.onLayout?.());
  expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
  scrollToEnd.mockClear();

  expect(screen.querySelector('button[aria-label="Jump to latest"]')).toBeNull();
  act(() => {
    scrollProps.current.onScrollBeginDrag?.();
    scrollProps.current.onScroll?.({
      nativeEvent: {
        contentOffset: { y: 100 },
        layoutMeasurement: { height: 600 },
        contentSize: { height: 3000 },
      },
    });
  });
  const jump = screen.querySelector<HTMLButtonElement>('button[aria-label="Jump to latest"]');
  expect(jump).not.toBeNull();
  act(() => jump?.click());
  expect(scrollToEnd).toHaveBeenCalledWith({ animated: true });
  expect(screen.querySelector('button[aria-label="Jump to latest"]')).toBeNull();
});

it("counts matches and steps through them with Previous/Next while keeping all messages", async () => {
  const screen = await open();
  const input = screen.querySelector<HTMLInputElement>('input[aria-label="Find in chat"]');
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(input, "note 3");
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // note 3, note 30..39 = 11 matches
  expect(screen.textContent).toContain("1/11");
  expect(screen.textContent).toContain("note 0");
  expect(scrollTo).toHaveBeenCalledWith({ y: 336, animated: true });

  const next = screen.querySelector<HTMLButtonElement>('button[aria-label="Next match"]');
  const prev = screen.querySelector<HTMLButtonElement>('button[aria-label="Previous match"]');
  act(() => next?.click());
  expect(screen.textContent).toContain("2/11");
  act(() => prev?.click());
  expect(screen.textContent).toContain("1/11");

  act(() => {
    setValue?.call(input, "missing-word");
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(screen.textContent).toContain("No matches");
});
