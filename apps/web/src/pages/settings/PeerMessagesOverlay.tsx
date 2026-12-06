import { Trans, useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { BotAvatarSet } from "@rakazo/contracts";
import {
  filterPeerMessages,
  loadPeerHistory,
  needsTimeSeparator,
  newestPageCards,
  pageCardSuperseded,
  peerConversations,
} from "@rakazo/core";
import {
  BotAvatar,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  ListSearchInput,
  Spinner,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, XIcon } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArtifactFileCard } from "../../components/messages/ArtifactFileCard";
import { Notice } from "../../components/Notice";
import { PageBlockCard } from "../../components/pages/PageBlockCard";
import { WindowChrome } from "../../components/WindowChrome";
import { TRANSCRIPT_CONTENT_PADDING } from "../../lib/chat/transcript-layout";
import { transcriptIsNearEnd } from "../../lib/chat/transcript-scroll";
import { desktopBridge, windowChromeKind } from "../../lib/platform/desktop";
import { useSpaceQueries } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import { TimeSeparator } from "../shell/chat/chat-context";
import { ArtifactImage, ChartBlockView } from "../shell/chat/message-cards";
import { ProductsBlockView } from "../shell/chat/products-block";

/**
 * Full-screen view-only transcript of a bot-to-bot exchange.
 * Opened from a Messaged / Message from chip in the human thread.
 */
export function PeerMessagesOverlay({
  botId,
  botName,
  botColor,
  botAvatarSet,
  peerBotId,
  peerBotName: initialPeerBotName,
  peerBotColor,
  peerBotAvatarSet,
  onClose,
}: {
  botId: string;
  botName: string;
  botColor: string;
  botAvatarSet?: BotAvatarSet;
  peerBotId: string;
  peerBotName: string;
  peerBotColor: string;
  peerBotAvatarSet?: BotAvatarSet;
  onClose: () => void;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale || "en";
  const desktop = desktopBridge();
  const chromeKind = windowChromeKind(desktop);
  const hasWindowChrome = chromeKind !== "none";
  const queries = useSpaceQueries();
  const history = useQuery({
    queryKey: [
      ...queries.threads.messages.queryKey({
        input: { botId, includePeerRuns: true },
      }),
      "peer-history",
    ],
    queryFn: ({ signal }) =>
      loadPeerHistory({
        signal,
        loadPage: (before, pageSignal) =>
          rpc.threads.messages({ botId, before, includePeerRuns: true }, { signal: pageSignal }),
      }),
  });
  // A revisit shows the cached exchange while it refreshes; Retry shows its progress.
  const historyReady = history.data !== undefined || !history.isFetching;
  const historyFailed = history.data === undefined && history.isError;
  const conversation = useMemo(() => {
    if (!history.data) return null;
    return peerConversations(history.data).find((entry) => entry.peerBotId === peerBotId) ?? null;
  }, [history.data, peerBotId]);
  const [query, setQuery] = useState("");
  const [atEnd, setAtEnd] = useState(true);
  const newestPages = newestPageCards(
    (conversation?.messages ?? []).map((message) => ({
      id: message.messageId,
      blocks: message.blocks ?? [],
    })),
  );
  const peerBotName = conversation?.peerBotName ?? initialPeerBotName;
  const visibleMessages = useMemo(
    () =>
      filterPeerMessages(conversation?.messages ?? [], query, {
        botName,
        peerBotName,
      }),
    [conversation?.messages, query, botName, peerBotName],
  );
  const isFiltering = query.trim().length > 0;
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const followingEnd = useRef(true);
  // The dialog portal can mount after cached history renders. Snap when the transcript
  // attaches, and again when the conversation refreshes if the reader is still following.
  const attachTranscript = useCallback(
    (element: HTMLDivElement | null) => {
      transcriptRef.current = element;
      if (element && conversation && followingEnd.current && !isFiltering) {
        element.scrollTop = element.scrollHeight;
      }
    },
    [conversation, isFiltering],
  );

  // Markdown blocks and images settle after the initial render; keep snapping while following.
  useEffect(() => {
    if (!conversation || isFiltering || typeof ResizeObserver === "undefined") return;
    const content = contentRef.current;
    if (!content) return;
    const observer = new ResizeObserver(() => {
      const scroller = transcriptRef.current;
      if (scroller && followingEnd.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [conversation, isFiltering]);

  function jumpToLatest() {
    const element = transcriptRef.current;
    followingEnd.current = true;
    setAtEnd(true);
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        data-testid="peer-conversation-view"
        showCloseButton={false}
        className="inset-0 top-0 left-0 flex h-full w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-background p-0 text-foreground ring-0 sm:max-w-none"
      >
        {/* macOS keeps its native window controls on the physical left. */}
        <div
          dir={chromeKind === "darwin" ? "ltr" : undefined}
          className={`app-drag grid items-center gap-4 border-b border-sidebar-border px-[18px] py-3.5 ${
            hasWindowChrome
              ? "grid-cols-[72px_minmax(0,1fr)_72px]"
              : "grid-cols-[1.75rem_minmax(0,1fr)_1.75rem]"
          }`}
        >
          <div>{hasWindowChrome ? <WindowChrome /> : null}</div>
          <DialogTitle
            className="flex min-w-0 max-w-full items-center justify-self-center gap-2 rounded-full bg-muted px-4 py-2 text-body-sm font-medium"
            dir="auto"
          >
            <BotAvatar avatarSet={botAvatarSet} color={botColor} identity={botId} size={20} />
            <span className="truncate" style={{ color: botColor }}>
              {botName}
            </span>
            <span className="text-muted-foreground" aria-hidden="true">
              ⇄
            </span>
            <BotAvatar
              avatarSet={peerBotAvatarSet}
              color={peerBotColor}
              identity={peerBotId}
              size={20}
            />
            <span className="truncate" style={{ color: peerBotColor }}>
              {peerBotName}
            </span>
          </DialogTitle>
          <DialogClose
            aria-label={t`Close`}
            render={
              <Button variant="ghost" size="icon-sm" className="app-no-drag justify-self-end" />
            }
          >
            <XIcon />
          </DialogClose>
        </div>

        {conversation && conversation.messages.length > 0 ? (
          <div className={`border-b border-sidebar-border py-2.5 ${TRANSCRIPT_CONTENT_PADDING}`}>
            <ListSearchInput
              query={query}
              setQuery={(next) => {
                setQuery(next);
                if (!next.trim()) {
                  followingEnd.current = true;
                  setAtEnd(true);
                }
              }}
              label={t`Search`}
              placeholder={t`Search`}
            />
          </div>
        ) : null}

        {history.data !== undefined && history.isError && !history.isFetching ? (
          <div className="px-4 pt-3">
            <Notice tone="error">
              <Trans>Could not load this chat.</Trans>{" "}
              <Button variant="link" size="xs" onClick={() => void history.refetch()}>
                <Trans>Retry now</Trans>
              </Button>
            </Notice>
          </div>
        ) : null}
        {!historyReady ? (
          <div className="grid flex-1 place-items-center px-8 text-center text-body text-muted-foreground/80">
            <Spinner aria-label={t`Loading…`} />
          </div>
        ) : historyFailed ? (
          <div className="grid flex-1 place-items-center px-8 text-center text-body text-muted-foreground/80">
            <div className="flex flex-col items-center gap-3">
              <Trans>Could not load this chat.</Trans>
              <Button variant="secondary" size="sm" onClick={() => void history.refetch()}>
                <Trans>Retry now</Trans>
              </Button>
            </div>
          </div>
        ) : !conversation || conversation.messages.length === 0 ? (
          <div className="grid flex-1 place-items-center px-8 text-center text-body text-muted-foreground/80">
            <Trans>No messages with {peerBotName} yet.</Trans>
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="grid flex-1 place-items-center px-8 text-center text-body text-muted-foreground/80">
            <Trans>No matches</Trans>
          </div>
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              ref={attachTranscript}
              data-testid="peer-conversation-transcript"
              onScroll={(event) => {
                const nearEnd = transcriptIsNearEnd(event.currentTarget);
                followingEnd.current = nearEnd;
                setAtEnd(nearEnd);
              }}
              className={`rk-scroll flex min-h-0 flex-1 flex-col overflow-y-auto py-5 md:py-6 ${TRANSCRIPT_CONTENT_PADDING}`}
            >
              <div ref={contentRef} className="flex flex-col gap-2.5">
                {visibleMessages.map((peerMessage, index) => {
                  const sent = peerMessage.direction === "sent";
                  const showTime =
                    Boolean(peerMessage.createdAt) &&
                    needsTimeSeparator(
                      peerMessage.createdAt,
                      visibleMessages[index - 1]?.createdAt,
                    );
                  return (
                    <Fragment key={`${peerMessage.messageId}-${index}`}>
                      {showTime ? (
                        <TimeSeparator createdAt={peerMessage.createdAt} locale={locale} />
                      ) : null}
                      <div className={`flex ${sent ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`${peerMessage.blocks?.some((block) => block.kind === "page" || block.kind === "chart" || block.kind === "products") ? "w-[552px]" : ""} max-w-[80%] rounded-2xl px-4 py-2.5 ${
                            sent ? "bg-accent" : "bg-muted"
                          }`}
                        >
                          <div
                            className="mb-1 text-label font-medium"
                            style={{ color: sent ? botColor : peerBotColor }}
                            dir="auto"
                          >
                            {sent ? botName : peerBotName}
                          </div>
                          <div className="text-body-lg leading-[1.5] text-foreground/90" dir="auto">
                            <ChatMarkdown>{peerMessage.text}</ChatMarkdown>
                            {peerMessage.blocks?.map((block, blockIndex) =>
                              block.kind === "image" ? (
                                <ArtifactImage
                                  key={blockIndex}
                                  target={{ botId }}
                                  artifactId={block.artifactId}
                                  name={block.name}
                                />
                              ) : block.kind === "file" ? (
                                <ArtifactFileCard
                                  key={blockIndex}
                                  target={{ botId }}
                                  artifactId={block.artifactId}
                                  name={block.name}
                                  mimeType={block.mimeType}
                                  size={block.size}
                                />
                              ) : block.kind === "chart" ? (
                                <ChartBlockView
                                  key={blockIndex}
                                  name={block.name}
                                  spec={block.spec}
                                  data={block.data}
                                />
                              ) : block.kind === "products" ? (
                                <ProductsBlockView key={blockIndex} items={block.items} />
                              ) : block.kind === "page" ? (
                                <PageBlockCard
                                  key={blockIndex}
                                  block={block}
                                  onOpen={onClose}
                                  updated={pageCardSuperseded(
                                    newestPages,
                                    peerMessage.messageId,
                                    block,
                                  )}
                                />
                              ) : null,
                            )}
                          </div>
                        </div>
                      </div>
                    </Fragment>
                  );
                })}
              </div>
            </div>
            <Button
              variant="floating"
              size="icon-lg"
              aria-label={t`Jump to latest`}
              aria-hidden={atEnd}
              tabIndex={atEnd ? -1 : 0}
              onClick={jumpToLatest}
              className={`absolute bottom-6 left-1/2 z-20 -translate-x-1/2 shadow-md transition-[opacity,transform,background-color] duration-200 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${
                atEnd ? "pointer-events-none translate-y-2 opacity-0" : "translate-y-0 opacity-100"
              }`}
            >
              <ArrowDown strokeWidth={1.8} className="size-[17px]" />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
