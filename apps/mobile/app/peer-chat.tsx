import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/native";
import type { PeerConversation } from "@rakazo/core";
import {
  displayName,
  findPeerMessageMatches,
  loadPeerHistory,
  needsTimeSeparator,
  newestPageCards,
  peerConversations,
  productTextLines,
} from "@rakazo/core";
import { typeScale } from "@rakazo/ui-tokens";
import type { DataTag, QueryKey } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from "react-native";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { InlineImageAttachment } from "../components/media/inline-image-attachment";
import { glassHeaderOptions } from "../components/native/glass-title";
import { NativeActionButton } from "../components/native/native-action-button";
import { NativeSymbol } from "../components/native/native-symbol";
import { SheetCloseButton } from "../components/native/sheet-close-button";
import { JumpToLatestButton } from "../components/thread/thread-list-controls";
import { TimeSeparator } from "../components/thread/time-separator";
import { errorText } from "../lib/api/user-error";
import { mobileTokens } from "../lib/appearance/appearance";
import { openMobileArtifact } from "../lib/artifacts/artifact-open";
import { useSideInsets } from "../lib/layout/side-insets";
import { isInlineImageBlock } from "../lib/messages/inline-image";
import { native, useResolvedAppearance, useThemedStyles } from "../lib/native/native";
import { NewestPageCards, PageCard } from "../lib/pages/page-card";
import { useChatOnScreen } from "../lib/pages/page-card-detail";
import { queryClient, rpcQuery } from "../lib/query/query";
import { useScreenQuery } from "../lib/query/screen-query";

/** View-only bot-to-bot exchange, opened from a Messaged / Message from chip in a bot's chat. */
export default function PeerChat() {
  useChatOnScreen();
  const router = useRouter();
  const sideInsets = useSideInsets();
  const insets = useSafeAreaInsets();
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const colorScheme = useResolvedAppearance();
  const tokens = mobileTokens();
  const params = useLocalSearchParams<{
    botId?: string;
    botName?: string;
    peerBotId?: string;
    peerBotName?: string;
    botColor?: string;
    peerBotColor?: string;
  }>();
  const botId = params.botId ?? "";
  const peerBotId = params.peerBotId ?? "";
  const botName = displayName(params.botName, t`Bot`);
  const pageRead = (before?: number) =>
    rpcQuery("threads/messages", { botId, before, includePeerRuns: true });
  const historyRead = {
    queryKey: [...pageRead().queryKey, "peer", peerBotId] as unknown as DataTag<
      QueryKey,
      PeerConversation | null,
      Error
    >,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const messages = await loadPeerHistory({
        signal,
        // Each page is its own request, cancelled with the page: a retry never joins one given up.
        loadPage: async (before, pageSignal) => {
          const page = pageRead(before);
          return await page.queryFn({
            client: queryClient,
            queryKey: page.queryKey,
            signal: pageSignal,
            meta: undefined,
          });
        },
      });
      const sources = messages.map((message) => ({
        ...message,
        createdAt: message.createdAt ?? "",
      }));
      return peerConversations(sources).find((entry) => entry.peerBotId === peerBotId) ?? null;
    },
    gcTime: 0,
  };
  const history = useScreenQuery(historyRead, { enabled: Boolean(botId && peerBotId) });
  const { refetch } = history;
  const retry = () => void refetch();
  const state:
    | { kind: "loading" }
    | { kind: "failed" }
    | { kind: "ready"; chat: PeerConversation | null } =
    // A failed re-read keeps the chat already on screen.
    history.data !== undefined
      ? { kind: "ready", chat: history.data }
      : history.isError && !history.isFetching
        ? { kind: "failed" }
        : { kind: "loading" };
  const scrollRef = useRef<ScrollViewInstance>(null);
  const rowOffsets = useRef(new Map<number, number>());
  const followingEnd = useRef(true);
  const [atEnd, setAtEnd] = useState(true);
  const [query, setQuery] = useState("");
  const [matchCursor, setMatchCursor] = useState(0);

  const chat = state.kind === "ready" ? state.chat : null;
  const messages = chat?.messages ?? [];
  const newestPages = newestPageCards(
    messages.map((message) => ({
      id: message.messageId,
      blocks: message.blocks ?? [],
    })),
  );
  const peerName = displayName(chat?.peerBotName ?? params.peerBotName, t`Bot`);
  const matches = useMemo(
    () =>
      findPeerMessageMatches(messages, query, {
        botName,
        peerBotName: peerName,
      }),
    [messages, query, botName, peerName],
  );
  const matchSet = useMemo(() => new Set(matches), [matches]);
  const hasQuery = query.trim().length > 0;
  const activeCursor = matches.length > 0 ? Math.min(matchCursor, matches.length - 1) : -1;
  const activeMessageIndex = activeCursor === -1 ? -1 : (matches[activeCursor] ?? -1);

  function snapToEnd(animated: boolean) {
    scrollRef.current?.scrollToEnd({ animated });
  }

  function scrollToMessage(messageIndex: number) {
    const y = rowOffsets.current.get(messageIndex);
    if (y === undefined) return;
    followingEnd.current = false;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 64), animated: true });
  }

  function stepMatch(by: 1 | -1) {
    if (matches.length === 0) return;
    const next = (activeCursor + by + matches.length) % matches.length;
    setMatchCursor(next);
    const target = matches[next];
    if (target !== undefined) scrollToMessage(target);
  }

  useEffect(() => {
    setMatchCursor(0);
    if (matches[0] !== undefined) {
      const y = rowOffsets.current.get(matches[0]);
      if (y !== undefined) {
        followingEnd.current = false;
        scrollRef.current?.scrollTo({ y: Math.max(0, y - 64), animated: true });
      }
    }
  }, [matches]);

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    const nearEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - 48;
    if (nearEnd) followingEnd.current = true;
    setAtEnd(nearEnd);
  }

  return (
    <View style={[styles.screen, sideInsets]}>
      <Stack.Screen
        options={{
          ...glassHeaderOptions(""),
          headerBackVisible: false,
          headerTitleAlign: "center",
          headerLeft: () => <SheetCloseButton onPress={() => router.back()} />,
          headerTitle: () => (
            <View style={styles.pill}>
              <Text
                numberOfLines={1}
                style={[styles.name, { color: params.botColor ?? tokens.foreground }]}
              >
                {botName}
              </Text>
              <Text style={styles.muted}>⇄</Text>
              <Text
                numberOfLines={1}
                style={[styles.name, { color: params.peerBotColor ?? tokens.foreground }]}
              >
                {peerName}
              </Text>
            </View>
          ),
        }}
      />
      {messages.length > 0 ? (
        <View style={styles.findBar}>
          <TextInput
            accessibilityLabel={t`Find in chat`}
            placeholder={t`Find in chat`}
            placeholderTextColor={native.secondaryLabel}
            value={query}
            onChangeText={(next) => {
              setQuery(next);
              if (!next.trim()) setMatchCursor(0);
            }}
            onSubmitEditing={() => stepMatch(1)}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.findInput}
          />
          {hasQuery ? (
            <Text style={styles.findCount} numberOfLines={1}>
              {matches.length === 0 ? t`No matches` : `${activeCursor + 1}/${matches.length}`}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t`Previous match`}
            disabled={matches.length === 0}
            onPress={() => stepMatch(-1)}
            hitSlop={6}
            style={[styles.findButton, matches.length === 0 && styles.findButtonDisabled]}
          >
            <NativeSymbol
              ios="chevron.up"
              android="chevron-up"
              color={tokens.foreground}
              size={18}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t`Next match`}
            disabled={matches.length === 0}
            onPress={() => stepMatch(1)}
            hitSlop={6}
            style={[styles.findButton, matches.length === 0 && styles.findButtonDisabled]}
          >
            <NativeSymbol
              ios="chevron.down"
              android="chevron-down"
              color={tokens.foreground}
              size={18}
            />
          </Pressable>
          {query ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t`Clear`}
              onPress={() => {
                setQuery("");
                setMatchCursor(0);
              }}
              hitSlop={6}
              style={styles.findButton}
            >
              <NativeSymbol ios="xmark" android="close" color={tokens.mutedForeground} size={16} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <View style={styles.body}>
        <ScrollView
          ref={scrollRef}
          // Opens at the latest message like a chat; older ones are above.
          onLayout={() => {
            if (followingEnd.current && !hasQuery && messages.length > 0) {
              snapToEnd(false);
            }
          }}
          onContentSizeChange={() => {
            if (followingEnd.current && !hasQuery) snapToEnd(false);
          }}
          onScrollBeginDrag={() => {
            followingEnd.current = false;
          }}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          style={styles.screen}
          contentContainerStyle={styles.content}
          contentInsetAdjustmentBehavior="automatic"
        >
          {state.kind === "loading" ? (
            <View style={styles.center}>
              <ActivityIndicator color={tokens.mutedForeground} />
            </View>
          ) : state.kind === "failed" ? (
            <View style={styles.center}>
              <Text style={styles.muted}>{t`Could not load this chat.`}</Text>
              <Pressable accessibilityRole="button" onPress={retry} hitSlop={8}>
                <Text style={styles.retry}>{t`Try again`}</Text>
              </Pressable>
            </View>
          ) : !messages.length ? (
            <View style={styles.center}>
              <Text style={styles.muted}>{t`No messages yet`}</Text>
            </View>
          ) : (
            messages.map((item, index) => {
              const sent = item.direction === "sent";
              const hasInlineImages = item.blocks?.some(isInlineImageBlock);
              const isMatched = matchSet.has(index);
              const isActiveMatch = index === activeMessageIndex;
              const bubbleStyle = [
                styles.bubble,
                sent && styles.sentBubble,
                isMatched && styles.matchedBubble,
                isActiveMatch && styles.activeMatchBubble,
              ];
              const showTime =
                Boolean(item.createdAt) &&
                needsTimeSeparator(item.createdAt, messages[index - 1]?.createdAt);
              return (
                <Fragment key={`${item.messageId}-${index}`}>
                  {showTime ? <TimeSeparator createdAt={item.createdAt} /> : null}
                  <View
                    onLayout={(event) => {
                      rowOffsets.current.set(index, event.nativeEvent.layout.y);
                    }}
                    style={[
                      styles.message,
                      item.blocks?.some((block) => block.kind === "page") && { width: "85%" },
                      sent ? styles.sent : styles.received,
                      hasInlineImages ? { gap: 8 } : bubbleStyle,
                    ]}
                  >
                    <View style={hasInlineImages ? bubbleStyle : undefined}>
                      <Text
                        style={[
                          styles.speaker,
                          {
                            color:
                              (sent ? params.botColor : params.peerBotColor) ?? tokens.foreground,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {sent ? botName : peerName}
                      </Text>
                      <ChatMarkdown palette={tokens} colorScheme={colorScheme}>
                        {item.text}
                      </ChatMarkdown>
                    </View>
                    {item.blocks?.map((block, blockIndex) => {
                      if (block.kind === "page")
                        return (
                          <NewestPageCards.Provider key={blockIndex} value={newestPages}>
                            <PageCard block={block} messageId={item.messageId} />
                          </NewestPageCards.Provider>
                        );
                      if (block.kind === "chart")
                        return (
                          <Text key={blockIndex} style={styles.muted}>
                            {`[chart: ${block.name}]`}
                          </Text>
                        );
                      if (block.kind === "products")
                        return (
                          <Text key={blockIndex} style={styles.muted}>
                            {productTextLines(block).join("\n")}
                          </Text>
                        );
                      if (block.kind !== "file" && block.kind !== "image") return null;
                      if (isInlineImageBlock(block))
                        return (
                          <InlineImageAttachment
                            key={blockIndex}
                            threadTarget={{ botId }}
                            artifactId={block.artifactId}
                            name={block.name}
                            mimeType={block.mimeType}
                            labelColor={tokens.foreground}
                            onOpen={() =>
                              router.push({
                                pathname: "/image",
                                params: {
                                  botId,
                                  artifactId: block.artifactId,
                                  name: block.name,
                                  mimeType: block.mimeType,
                                },
                              })
                            }
                          />
                        );
                      return (
                        <View key={blockIndex} style={hasInlineImages ? bubbleStyle : undefined}>
                          <NativeActionButton
                            label={block.name}
                            prominence="plain"
                            onPress={() =>
                              void openMobileArtifact(
                                { botId },
                                block.artifactId,
                                block.name,
                                block.mimeType,
                              ).catch((error) =>
                                Alert.alert(
                                  t`Could not open file`,
                                  errorText(error, t`Try again.`),
                                ),
                              )
                            }
                          />
                        </View>
                      );
                    })}
                  </View>
                </Fragment>
              );
            })
          )}
        </ScrollView>
        {!atEnd && messages.length > 0 ? (
          <JumpToLatestButton
            bottomInset={insets.bottom}
            insetEnd={16}
            unread={false}
            onPress={() => {
              followingEnd.current = true;
              setAtEnd(true);
              snapToEnd(true);
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

function createStyles() {
  const tokens = mobileTokens();
  return StyleSheet.create({
    pill: {
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderRadius: 24,
      backgroundColor: tokens.muted,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    name: { ...typeScale.footnote, fontWeight: "600", flexShrink: 1 },
    screen: { flex: 1, backgroundColor: native.page },
    body: { flex: 1 },
    findBar: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginHorizontal: 16,
      marginTop: 10,
      marginBottom: 4,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 10,
      backgroundColor: native.fill,
    },
    findInput: {
      flex: 1,
      minWidth: 0,
      color: native.label,
      fontSize: 15,
      paddingVertical: 6,
    },
    findCount: {
      color: tokens.mutedForeground,
      ...typeScale.footnote,
      fontVariant: ["tabular-nums"],
      paddingHorizontal: 4,
    },
    findButton: {
      width: 32,
      height: 32,
      borderRadius: 8,
      alignItems: "center",
      justifyContent: "center",
    },
    findButtonDisabled: { opacity: 0.35 },
    content: { flexGrow: 1, paddingHorizontal: 16, paddingVertical: 16, gap: 10 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
    muted: { color: tokens.mutedForeground, ...typeScale.body, textAlign: "center" },
    retry: { color: tokens.link, ...typeScale.body },
    message: { maxWidth: "85%" },
    bubble: {
      borderRadius: 20,
      paddingHorizontal: 14,
      paddingVertical: 9,
      backgroundColor: tokens.muted,
    },
    matchedBubble: {
      borderWidth: 1,
      borderColor: tokens.border,
    },
    activeMatchBubble: {
      borderWidth: 2,
      borderColor: tokens.primary,
    },
    sent: { alignSelf: "flex-end" },
    received: { alignSelf: "flex-start" },
    sentBubble: { backgroundColor: tokens.accent },
    speaker: { color: tokens.mutedForeground, ...typeScale.footnote, marginBottom: 4 },
  });
}
