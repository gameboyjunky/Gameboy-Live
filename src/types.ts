export type GBButton =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'a'
  | 'b'
  | 'start'
  | 'select';

export const GB_BUTTONS: GBButton[] = [
  'up',
  'down',
  'left',
  'right',
  'a',
  'b',
  'start',
  'select',
];

export type MultiplayerMode = 'link-cable' | 'shared-screen';
export type RoomVisibility = 'private' | 'public';
export type DeviceKind = 'desktop' | 'mobile';
export type LCDPaletteId = 'dmg' | 'pocket' | 'amber' | 'slate';

export interface RomInfo {
  title: string;
  fileName: string;
  hash: string;
  sizeBytes: number;
  mbcName: string;
  mbcType: number;
  ramSizeBytes: number;
  isHomebrew?: boolean;
  homebrewId?: string;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  role: 'host' | 'guest';
  device: DeviceKind;
  ready: boolean;
  romTitle: string | null;
  romHash: string | null;
  joinedAt: number;
}

export interface RoomState {
  code: string;
  mode: MultiplayerMode;
  visibility: RoomVisibility;
  createdAt: number;
  players: LobbyPlayer[];
  romMatch: boolean;
}

export interface PublicRoomSummary {
  code: string;
  hostName: string;
  mode: MultiplayerMode;
  romTitle: string | null;
  playerCount: number;
  maxPlayers: number;
  createdAt: number;
}

export interface SaveSlotMeta {
  id: string;
  romHash: string;
  romTitle: string;
  slotIndex: number; // 0 = Quick Save, 1..4 = Slots 1..4
  label: string;
  savedAt: number;
  sizeBytes: number;
  source: 'local' | 'peer-sync';
  thumbnailDataUrl?: string;
}

export interface SaveSlotRecord extends SaveSlotMeta {
  data: Uint8Array;
}

export type KeyBindings = Record<GBButton, string>;
export type GamepadBindings = Record<GBButton, number>;

export interface TouchButtonMapping {
  aTarget: GBButton;
  bTarget: GBButton;
  startTarget: GBButton;
  selectTarget: GBButton;
  turboA: boolean;
  turboB: boolean;
  scale: 'compact' | 'standard' | 'large';
  opacity: number;
  haptics: boolean;
}

export interface ControllerConfig {
  keyboard: KeyBindings;
  gamepad: GamepadBindings;
  touch: TouchButtonMapping;
}

export type PeerConnectionStatus =
  | 'idle'
  | 'waiting'
  | 'signaling'
  | 'connected-p2p'
  | 'connected-relay'
  | 'disconnected';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
}
