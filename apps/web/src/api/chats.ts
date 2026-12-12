import type {
  AnswerChatJoinRequestParams,
  AnswerChatJoinRequestResult,
  BlockUserParams,
  BlockUserResult,
  DeleteChatParams,
  DeleteChatProfilePhotoParams,
  DeleteChatProfilePhotoResult,
  DeleteChatResult,
  CreateChatInviteLinkParams,
  CreateTopicParams,
  CreateTopicResult,
  DeleteTopicHistoryParams,
  DeleteTopicHistoryResult,
  EditChatInviteLinkParams,
  EditChatInviteLinkResult,
  EditTopicParams,
  EditTopicResult,
  CreateChatInviteLinkResult,
  DeleteMyProfilePhotoResult,
  DialogDto,
  DraftDto,
  GetChatInviteLinksResult,
  GetChatJoinRequestsResult,
  GetDialogsResult,
  GetDraftsResult,
  GetChatMembersResult,
  GetMeResult,
  GetTopicsParams,
  GetTopicsResult,
  GetProfileResult,
  KickChatMemberParams,
  KickChatMemberResult,
  JoinChatParams,
  JoinChatResult,
  JoinInviteParams,
  JoinInviteResult,
  LeaveChatParams,
  LeaveChatResult,
  MeDto,
  PeerId,
  ReorderPinnedTopicsParams,
  ReorderPinnedTopicsResult,
  ResolveChatParams,
  ResolveChatResult,
  RegenerateChatInviteLinkResult,
  ResolveInviteParams,
  ResolveInviteResult,
  RevokeChatInviteLinkParams,
  RevokeChatInviteLinkResult,
  SaveDraftParams,
  SaveDraftResult,
  SearchContactsParams,
  SearchContactsResult,
  SetArchivedResult,
  SetAutoDeleteResult,
  SetChatMemberBannedParams,
  SetChatMemberBannedResult,
  SetChatMemberRestrictedParams,
  SetChatMemberRestrictedResult,
  SetChatMemberRoleParams,
  SetChatMemberRoleResult,
  SetBlockedResult,
  SetChatUsernameParams,
  SetChatUsernameResult,
  SetMutedResult,
  SetMyUsernameParams,
  SetMyUsernameResult,
  SetGeneralTopicHiddenParams,
  SetGeneralTopicHiddenResult,
  SetPinnedResult,
  SetTopicClosedParams,
  SetTopicClosedResult,
  SetTopicPinnedParams,
  SetTopicPinnedResult,
  SetUnreadMarkedResult,
  UpdateChatProfileParams,
  UpdateChatProfileResult,
  UpdateMyProfileParams,
  UpdateMyProfileResult,
} from '../types';
import { t } from '../i18n';
import { batchResult, rpc, rpcBatch } from './request';

/**
The chat-list half of the bridge: the dialogs, the archive that is a read of
its own, the combined boot read, a peer's profile, and the resolution of a
chat a link or a forward names.
*/

export const fetchDialogs = (): Promise<GetDialogsResult> => rpc('getDialogs', { limit: 100 });

/**
Reads the account's archive: the chats Telegram keeps in the peer folder 1.
It is a separate read from the chat list, because one limit over both would
cost the main list the chats the archive holds.
*/
export const fetchArchivedDialogs = (): Promise<GetDialogsResult> => rpc('getDialogs', { limit: 100, archived: true });

/**
Moves a chat into the archive, or back out of it.
*/
export const setArchived = (chatId: PeerId, archived: boolean): Promise<SetArchivedResult> => rpc('setArchived', { chatId, archived });

/**
Pins a chat in its list, or unpins it. Telegram keeps a pinned block per
peer folder, so the main list and the archive each have their own.
*/
export const setPinned = (chatId: PeerId, pinned: boolean): Promise<SetPinnedResult> => rpc('setPinned', { chatId, pinned });

/**
Mutes a chat's notifications — permanently, or until `muteUntil` (unix
seconds) when one is named — or unmutes them. The engine holds the settings;
the browser only names the chat, the state it asked for and the timed
expiry. Absent, the mute is permanent.
*/
export const setMuted = (chatId: PeerId, muted: boolean, muteUntil?: number): Promise<SetMutedResult> =>
  rpc('setMuted', { chatId, muted, ...(muteUntil !== undefined && { muteUntil }) });

/**
Marks a chat as unread, or clears the manual mark. The mark stands beside
the genuine unread count rather than inside it, so a marked read chat
badges as one unread message without claiming a backlog that is not there.
The engine holds the peer; the browser only names the chat and the state.
*/
export const setUnreadMarked = (chatId: PeerId, marked: boolean): Promise<SetUnreadMarkedResult> =>
  rpc('setUnreadMarked', { chatId, marked });

/**
Sets a chat's auto-delete timer, or clears it with `0`: new messages in the
chat are deleted by Telegram once they are that many seconds old.
*/
export const setAutoDelete = (chatId: PeerId, periodSeconds: number): Promise<SetAutoDeleteResult> =>
  rpc('setAutoDelete', { chatId, periodSeconds });

/**
Saves a chat's unsent draft on Telegram, or deletes it when the text is
empty. The composer's debounced typing save; a refusal is the caller's to
absorb silently — the next keystroke retries.
*/
export const saveDraft = (params: SaveDraftParams): Promise<SaveDraftResult> => rpc('saveDraft', { ...params });

/**
Leaves a group or channel the account has joined. Telegram does not let a
creator leave their own chat, so the refusal is reported rather than hidden.
*/
export const leaveChat = (params: LeaveChatParams): Promise<LeaveChatResult> => rpc('leaveChat', { ...params });

/**
Deletes a private chat's history on this account. `revoke` is the checkbox
that deletes the messages for the other party too; it is one Telegram call,
not a second request after the first delete.
*/
export const deleteChat = (params: DeleteChatParams): Promise<DeleteChatResult> => rpc('deleteChat', { ...params });

/**
Blocks a bot after its chat was deleted. Its own bridge call so a refusal
has its own outcome and cannot look like a failed deletion.
*/
export const blockUser = (params: BlockUserParams): Promise<BlockUserResult> => rpc('blockUser', { ...params });

/**
Blocks or unblocks a user. The engine holds the list; the browser only names
the chat and the state it asked for, so a retry is a set, not a toggle.
*/
export const setBlocked = (chatId: PeerId, blocked: boolean): Promise<SetBlockedResult> => rpc('setBlocked', { chatId, blocked });

/**
The signed-in shell's first read: who the account is and the chat list.

Both come back in one request, and the account's own profile is a failure
that must not cost the chat list: the shell shows the chat list either way.
*/
export async function fetchBootstrap(): Promise<{ me: MeDto | null; dialogs: DialogDto[]; drafts: DraftDto[] }> {
  const outcomes = await rpcBatch([{ method: 'getMe' }, { method: 'getDialogs', params: { limit: 100 } }, { method: 'getDrafts' }]);
  const me = outcomes[0]?.ok ? (outcomes[0].result as GetMeResult).me : null;
  const dialogs = batchResult<GetDialogsResult>(outcomes[1], t('errors.chatListRead', 'The Chat List Could Not Be Read')).dialogs;
  // Drafts are a courtesy read beside the boot: their absence costs a
  // restored composer, not the chat list, so a failed read answers empty
  // the way the account read does.
  const drafts = outcomes[2]?.ok ? (outcomes[2].result as GetDraftsResult).drafts : [];
  return { me, dialogs, drafts };
}

/**
Reads a peer's profile: the bio of a person, the description and the member
count of a group or a channel. It is read on demand — the profile is what the
reader asks for when they open it, and a thread open would otherwise pay for
a read nobody looks at.
*/
export const fetchProfile = (chatId: PeerId): Promise<GetProfileResult> => rpc('getProfile', { chatId });

/**
Reads one page of a chat's participants: the member list behind the profile
popup's Members row, searched and paged by Telegram itself.
*/
export const fetchChatMembers = (
  chatId: PeerId,
  params: { query?: string; filter?: 'recent' | 'all' | 'admins' | 'banned' | 'restricted'; offset?: number; limit?: number } = {},
): Promise<GetChatMembersResult> => rpc('getChatMembers', { chatId, ...params });

/**
Reads one page of a forum supergroup's topics: the list behind the topics
pane, paged by Telegram's own offset triple (unix seconds, passed back
verbatim as the next page's cursor). A directory read like the member list:
memory-only in the SPA, never an IndexedDB paint.
*/
export const fetchTopics = (params: GetTopicsParams): Promise<GetTopicsResult> => rpc('getTopics', { ...params });

/**
Creates a forum topic, answering-first with the fresh topic.
*/
export const createTopic = (params: CreateTopicParams): Promise<CreateTopicResult> => rpc('createTopic', { ...params });

/**
Renames a forum topic, answering with the fresh topic.
*/
export const editTopic = (params: EditTopicParams): Promise<EditTopicResult> => rpc('editTopic', { ...params });

/**
Closes or reopens a forum topic.
*/
export const setTopicClosed = (params: SetTopicClosedParams): Promise<SetTopicClosedResult> => rpc('setTopicClosed', { ...params });

/**
Pins or unpins a forum topic.
*/
export const setTopicPinned = (params: SetTopicPinnedParams): Promise<SetTopicPinnedResult> => rpc('setTopicPinned', { ...params });

/**
Orders the pinned forum topics.
*/
export const reorderPinnedTopics = (params: ReorderPinnedTopicsParams): Promise<ReorderPinnedTopicsResult> =>
  rpc('reorderPinnedTopics', { ...params });

/**
Deletes a forum topic and all its history.
*/
export const deleteTopicHistory = (params: DeleteTopicHistoryParams): Promise<DeleteTopicHistoryResult> =>
  rpc('deleteTopicHistory', { ...params });

/**
Shows or hides the General topic.
*/
export const setGeneralTopicHidden = (params: SetGeneralTopicHiddenParams): Promise<SetGeneralTopicHiddenResult> =>
  rpc('setGeneralTopicHidden', { ...params });

/**
Promotes a member to administrator (or demotes them), carrying the rights
and custom title the promote dialog settled.
*/
export const setChatMemberRole = (params: SetChatMemberRoleParams): Promise<SetChatMemberRoleResult> =>
  rpc('setChatMemberRole', { ...params });

/**
Restricts a member to the named permissions, or lifts every restriction
with `restricted: false`.
*/
export const setChatMemberRestricted = (params: SetChatMemberRestrictedParams): Promise<SetChatMemberRestrictedResult> =>
  rpc('setChatMemberRestricted', { ...params });

/**
Bans a member from the chat, or lifts a ban without re-adding them.
*/
export const setChatMemberBanned = (params: SetChatMemberBannedParams): Promise<SetChatMemberBannedResult> =>
  rpc('setChatMemberBanned', { ...params });

/**
Removes a member from the chat the kicking way: banned and immediately
unbanned, so the front door stays open.
*/
export const kickChatMember = (params: KickChatMemberParams): Promise<KickChatMemberResult> => rpc('kickChatMember', { ...params });

/**
Reads the account's own invite links for a chat, the primary first: the
list behind the profile popup's Invite Link row. It is read on open and
fresh after every write here, never cached — a revoked link served from
disk would still look joinable.
*/
export const fetchChatInviteLinks = (chatId: PeerId): Promise<GetChatInviteLinksResult> => rpc('getChatInviteLinks', { chatId });

/**
Creates an additional invite link with the term, cap and approval the
dialog settled. Answer-first like the member writes: the dialog re-reads
on the bridge's word.
*/
export const createChatInviteLink = (params: CreateChatInviteLinkParams): Promise<CreateChatInviteLinkResult> =>
  rpc('createChatInviteLink', { ...params });

/**
Revokes an invite link by its full address. Revoking the primary answers
with its replacement instead.
*/
export const revokeChatInviteLink = (params: RevokeChatInviteLinkParams): Promise<RevokeChatInviteLinkResult> =>
  rpc('revokeChatInviteLink', { ...params });

/**
Regenerates the primary invite link, answering with the new one.
*/
export const regenerateChatInviteLink = (chatId: PeerId): Promise<RegenerateChatInviteLinkResult> =>
  rpc('regenerateChatInviteLink', { chatId });

/**
Edits one of the account's own additional links — its name, term, cap or
approval — answering with the link as Telegram now holds it. Only the
fields present change; an explicit null clears. Answer-first like the
other writes here: the dialog re-reads on the bridge's word.
*/
export const editChatInviteLink = (params: EditChatInviteLinkParams): Promise<EditChatInviteLinkResult> =>
  rpc('editChatInviteLink', { ...params });

/**
Reads a chat's pending join requests — who asked to join through an
approval-gated link and awaits an answer. Read on the dialog's open and
fresh after every answer, never cached: an answered request served from
disk would still look pending.
*/
export const fetchChatJoinRequests = (chatId: PeerId): Promise<GetChatJoinRequestsResult> => rpc('getChatJoinRequests', { chatId });

/**
Answers one join request: approve admits the requester, decline turns
them away. Answer-first like the member writes: the row goes only once
the bridge has answered.
*/
export const answerChatJoinRequest = (params: AnswerChatJoinRequestParams): Promise<AnswerChatJoinRequestResult> =>
  rpc('answerChatJoinRequest', { ...params });

/**
Edits the account's own name and bio: only the fields present are sent,
and an empty `lastName` or `about` clears that field.
*/
export const updateMyProfile = (params: UpdateMyProfileParams): Promise<UpdateMyProfileResult> => rpc('updateMyProfile', { ...params });

/**
Sets the account's public username, or removes it with `null`.
*/
export const setMyUsername = (params: SetMyUsernameParams): Promise<SetMyUsernameResult> => rpc('setMyUsername', { ...params });

/**
Removes the account's own profile photo.
*/
export const deleteMyProfilePhoto = (): Promise<DeleteMyProfilePhotoResult> => rpc('deleteMyProfilePhoto', {});

/**
Edits a group or channel's title and description: only the fields present
are sent, and an empty `about` clears the description.
*/
export const updateChatProfile = (params: UpdateChatProfileParams): Promise<UpdateChatProfileResult> =>
  rpc('updateChatProfile', { ...params });

/**
Sets a supergroup's or channel's public username, or removes it with `null`:
its own Telegram call beside the title and description edit, exactly like
the account's own `setMyUsername`.
*/
export const setChatUsername = (params: SetChatUsernameParams): Promise<SetChatUsernameResult> => rpc('setChatUsername', { ...params });

/**
Removes a group or channel's profile photo.
*/
export const deleteChatProfilePhoto = (params: DeleteChatProfilePhotoParams): Promise<DeleteChatProfilePhotoResult> =>
  rpc('deleteChatProfilePhoto', { ...params });

/**
Resolves the chat a link or a forward names. The engine turns the username or
marked id into a peer and answers its DTO with whether this account is in it.
*/
export const resolveChat = (params: ResolveChatParams): Promise<ResolveChatResult> => rpc('resolveChat', { ...params });

/**
Reads the account's contacts, or searches Telegram for people and public
chats. A blank query is the address book the new-message picker opens with.
*/
export const searchContacts = (params: SearchContactsParams = {}): Promise<SearchContactsResult> => rpc('searchContacts', { ...params });

/**
Joins a resolved public chat, or reports that an admin must approve the
request or that a guard bot wants its web view opened.
*/
export const joinChat = (params: JoinChatParams): Promise<JoinChatResult> => rpc('joinChat', { ...params });

/**
Resolves a private invite link: the chat when the account is already in it, or
the card Telegram describes for one it is not.
*/
export const resolveInvite = (params: ResolveInviteParams): Promise<ResolveInviteResult> => rpc('resolveInvite', { ...params });

/**
Joins the chat an invite link names, with the same three outcomes as a public
chat's join.
*/
export const joinInvite = (params: JoinInviteParams): Promise<JoinInviteResult> => rpc('joinInvite', { ...params });
