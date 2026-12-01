import { Archive, buttonVariants, ChevronDown, ChevronRight, DropdownMenu, MessageCirclePlus, Search, X } from "@openbot/ui";
import { createScrollFades } from "@openbot/ui/components/createScrollFades";
import { sidebarMessageTime } from "@openbot/ui/features/sidebar/sidebar-filtering";
import { useText } from "@openbot/ui/text";
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import { ThreadStatusMark, ThreadStatusText, ThreadTabIcon, threadAttention } from "./ThreadStatusMark";
import { ThreadTitle } from "./ThreadTitle";
import type { ThreadHeaderProps, ThreadItem, ThreadRowMode, ThreadStem } from "./thread-types";

function foldThreadText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function ThreadStemMark(props: { stem: ThreadStem }) {
  return (
    <span class="agent-threads-menu-stem" aria-hidden="true">
      <For each={props.stem.through}>
        {(line) => <span class={["agent-threads-stem-rail", line && "agent-threads-stem-line"]} />}
      </For>
      <span class={["agent-threads-stem-elbow", props.stem.last && "agent-threads-stem-last"]} />
    </span>
  );
}

function ThreadMenuList(
  props: ThreadHeaderProps & {
    threads: readonly ThreadItem[];
    archivedMatches?: readonly ThreadItem[];
    searching?: boolean;
    hasQuery?: boolean;
  },
) {
  const { format, t } = useText();
  const fades = createScrollFades();
  onSettled(() => fades.stop);
  const current = (id: string) => (id === props.activeId ? "true" : undefined);
  const empty = () => props.threads.length === 0 && (props.archivedMatches?.length ?? 0) === 0;
  return (
    <div class={["agent-threads-menu-list", fades.classes()]} ref={fades.bind} onScroll={fades.measure}>
      <Show when={props.hasQuery && empty()}>
        <div class="agent-threads-menu-empty">
          {props.searching ? t("conversation.globalSearch.searching") : t("conversation.globalSearch.empty")}
        </div>
      </Show>
      <For each={props.threads}>
        {(thread) => (
          <DropdownMenu.Item
            class="agent-threads-menu-item"
            aria-current={current(thread.id)}
            onSelectAfterClose={() => props.onOpen(thread.id)}
          >
            <Show when={thread.stem}>{(stem) => <ThreadStemMark stem={stem()} />}</Show>
            <ThreadTitle class="agent-threads-menu-title" title={thread.title} />
            <ThreadStatusMark status={thread.status} unread={thread.unread} />
            <span class="agent-threads-menu-time ui-menu-trailing">{sidebarMessageTime(thread.updatedAt, format)}</span>
          </DropdownMenu.Item>
        )}
      </For>
      <For each={props.archivedMatches ?? []}>
        {(thread) => (
          <DropdownMenu.Item
            class="agent-threads-menu-item"
            onSelectAfterClose={() => props.onRestore(thread.id)}
          >
            <Archive class="agent-threads-menu-archived-icon" aria-hidden="true" />
            <ThreadTitle class="agent-threads-menu-title" title={thread.title} />
            <span class="agent-threads-menu-time ui-menu-trailing">{sidebarMessageTime(thread.updatedAt, format)}</span>
          </DropdownMenu.Item>
        )}
      </For>
    </div>
  );
}

function ThreadMenuTrigger(props: ThreadHeaderProps & { mode: ThreadRowMode }) {
  const { t } = useText();
  const active = () => props.tabs.find((thread) => thread.id === props.activeId);
  const switcher = () => (props.mode === "compact" ? active() : undefined);
  const unreadInMenu = () =>
    props.threads.some(
      (thread) =>
        (thread.unread ?? 0) > 0 &&
        thread.id !== props.activeId &&
        (props.mode !== "tabs" || !props.tabs.some((tab) => tab.id === thread.id)),
    );
  const allLabel = () => t(unreadInMenu() ? "conversation.threads.allUnread" : "conversation.threads.all");
  return (
    <Show
      when={switcher()}
      fallback={
        <DropdownMenu.Trigger
          class={buttonVariants({
            variant: "ghost",
            size: "icon-sm",
            class: "agent-threads-icon-button agent-threads-menu-button no-drag",
          })}
          aria-label={allLabel()}
          title={allLabel()}
        >
          <ChevronDown aria-hidden="true" />
          <Show when={unreadInMenu()}>
            <span class="agent-threads-menu-unread" aria-hidden="true" />
          </Show>
        </DropdownMenu.Trigger>
      }
    >
      {(thread) => (
        <DropdownMenu.Trigger
          class={buttonVariants({ variant: "ghost", size: "sm", class: "agent-threads-switcher no-drag" })}
          data-attention={threadAttention(thread().status)}
          title={thread().title}
          aria-label={t("conversation.threads.current", { title: thread().title })}
          aria-description={unreadInMenu() ? t("conversation.threads.allUnread") : undefined}
        >
          <span class="agent-threads-switcher-icon" aria-hidden="true">
            <ThreadTabIcon status={thread().status} />
          </span>
          <ThreadTitle class="agent-threads-tab-title" title={thread().title} />
          <ThreadStatusText status={thread().status} />
          <ChevronDown class="agent-threads-switcher-chevron" aria-hidden="true" />
          <Show when={unreadInMenu()}>
            <span class="agent-threads-menu-unread" aria-hidden="true" />
          </Show>
        </DropdownMenu.Trigger>
      )}
    </Show>
  );
}

export function ThreadMenu(props: ThreadHeaderProps & { mode: ThreadRowMode }) {
  const { t, format } = useText();
  let archivedMenu: HTMLDivElement | undefined;
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [remoteMatchedIds, setRemoteMatchedIds] = createSignal<ReadonlySet<string>>(new Set());
  const [remoteSearching, setRemoteSearching] = createSignal(false);
  let searchSeq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => {
    if (searchTimer) clearTimeout(searchTimer);
  });

  createEffect(open, (isOpen) => {
    if (!isOpen) {
      setQuery("");
      setRemoteMatchedIds(new Set<string>());
      setRemoteSearching(false);
    }
  });

  createEffect(
    () => query().trim(),
    (trimmed) => {
      if (searchTimer) clearTimeout(searchTimer);
      const seq = ++searchSeq;
      const search = props.onSearchMessages;
      if (!search || trimmed.length < 2) {
        setRemoteMatchedIds(new Set<string>());
        setRemoteSearching(false);
        return;
      }
      setRemoteSearching(true);
      searchTimer = setTimeout(() => {
        void search(trimmed)
          .then((ids) => {
            if (seq === searchSeq) setRemoteMatchedIds(ids);
          })
          .catch(() => {
            if (seq === searchSeq) setRemoteMatchedIds(new Set<string>());
          })
          .finally(() => {
            if (seq === searchSeq) setRemoteSearching(false);
          });
      }, 200);
    },
  );

  const foldedQuery = createMemo(() => foldThreadText(query().trim()));
  const hasQuery = () => foldedQuery().length > 0;
  const matchesThread = (thread: ThreadItem) => {
    const q = foldedQuery();
    if (!q) return true;
    return foldThreadText(thread.title).includes(q) || remoteMatchedIds().has(thread.id);
  };
  const filteredThreads = createMemo(() => (hasQuery() ? props.threads.filter(matchesThread) : props.threads));
  const filteredArchived = createMemo(() => (hasQuery() ? props.archived.filter(matchesThread) : []));

  return (
    <DropdownMenu.Root open={open()} onOpenChange={setOpen} placement="bottom-start" gutter={4}>
      <ThreadMenuTrigger {...props} />
      <DropdownMenu.Portal>
        <DropdownMenu.Content class="agent-threads-menu">
          <Show when={props.threads.length > 0 || props.archived.length > 0}>
            <div
              class="agent-threads-menu-search"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
            >
              <Search class="agent-threads-menu-search-icon" aria-hidden="true" />
              <input
                type="text"
                class="agent-threads-menu-search-input"
                value={query()}
                placeholder={t("common.search")}
                onInput={(event) => setQuery(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Escape") event.stopPropagation();
                }}
              />
              <Show when={query().length > 0}>
                <button
                  type="button"
                  class="agent-threads-menu-search-clear"
                  aria-label={t("common.close")}
                  onClick={() => setQuery("")}
                >
                  <X aria-hidden="true" />
                </button>
              </Show>
            </div>
          </Show>
          <DropdownMenu.Item disabled={!props.canStartNew} onSelectAfterClose={props.onNew}>
            <MessageCirclePlus aria-hidden="true" />
            {t("conversation.threads.new")}
          </DropdownMenu.Item>
          <Show when={props.threads.length > 0 || hasQuery()}>
            <DropdownMenu.Separator />
            <ThreadMenuList
              {...props}
              threads={filteredThreads()}
              archivedMatches={filteredArchived()}
              searching={remoteSearching()}
              hasQuery={hasQuery()}
            />
          </Show>
          <Show when={!hasQuery() && (props.archived.length > 0 || props.olderArchived)}>
            <DropdownMenu.Separator />
            <DropdownMenu.Sub>
              <DropdownMenu.SubTrigger>
                <Archive class="agent-context-icon size-4" aria-hidden="true" />
                <span>{t("conversation.threads.archived")}</span>
                <ChevronRight class="agent-context-submenu-chevron size-4" aria-hidden="true" />
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                  ref={(element: HTMLDivElement) => {
                    archivedMenu = element;
                  }}
                  class="ui-action-menu agent-context-menu agent-context-submenu agent-threads-archived"
                >
                  <For each={props.archived}>
                    {(thread) => (
                      <DropdownMenu.Item
                        class="agent-threads-menu-item"
                        onSelectAfterClose={() => props.onRestore(thread.id)}
                      >
                        <ThreadTitle class="agent-threads-menu-title" title={thread.title} />
                        <span class="agent-threads-menu-time ui-menu-trailing">
                          {sidebarMessageTime(thread.updatedAt, format)}
                        </span>
                      </DropdownMenu.Item>
                    )}
                  </For>
                  <Show when={props.olderArchived}>
                    {(older) => (
                      <DropdownMenu.Item
                        class="agent-threads-menu-item"
                        closeOnSelect={false}
                        disabled={older().loading}
                        onSelect={() => {
                          archivedMenu?.focus();
                          props.onShowOlderArchived?.();
                        }}
                      >
                        {t("conversation.threads.archivedOlder")}
                      </DropdownMenu.Item>
                    )}
                  </Show>
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>
          </Show>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
