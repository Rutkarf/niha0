import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ceoOfficeStateEqual,
  type CeoOfficeState,
} from '../../../core/approval/ceo-approval.models';
import {
  DATA_LIBRARIES,
  type WorkspaceEntity,
} from '../../../core/workspace/workspace-catalog';
import {
  CAMERA_DEFAULT_FOV,
  CAMERA_ROOM_PADDING,
  applyFramingToCamera,
  initializeRoomCamera,
  type RoomCameraFraming,
} from './camera-framing';
import { attachChiefPhone, createCartoonAvatar } from './avatar.factory';
import { createAgentDesk, createCeoOffice, type CeoOfficeOptions } from './desk.factory';
import { updateCeoAvatarVisuals } from './ceo-avatar.factory';
import {
  triggerBellPress,
  updateCeoBellVisuals,
  updateCeoDoorVisuals,
  type CeoDoorParts,
} from './ceo-door.factory';
import { createCeoStaffAssistants } from './ceo-staff.factory';
import { createCentralizers, tickCentralizer, type CentralizerRuntime } from './centralizer.factory';
import {
  AISLE_X,
  CENTRALIZERS,
  CEO_POS as CEO_LAYOUT,
  DESK_BY_CODE,
  DESK_POSITIONS,
  ROOM,
  TOTEM_ANIMALS,
} from './layout';
import { createLedPair, pulseLeds, setLedMode, tickLedPair } from './led.factory';
import type { ScenicRuntime } from './mezzanine.factory';
import { CHIEF_PLATFORM, NIHAO_ROW_LAYOUTS, resolveRowDeskCode, rowDeskCode } from '../config/row-layout';
import { buildNihaoLedLayout, ledModeForAgentStatus, type NihaoLedSnapshot } from '../config/agent-desk-led';
import { createAgentRowDesks, createChiefDesk, isChiefDeskFacingRow, type RowAgentRuntime } from './agent-row.factory';
import { createJarvisHoop } from './jarvis-hoop.factory';
import { setDeskLabelVisible } from './desk-nameplate.factory';
import { createChiefPlatform } from './row-platform.factory';
import { createTotemAnimal, tickTotem } from './totem.factory';
import {
  resolveAgentVisualStatus,
  STATUS_TINT,
  blendHex,
  statusLabelFr,
} from './agent-status-visuals';
import { createFocusRing, setFocusRingAccent, setFocusRingState } from './focus-ring.factory';
import {
  pulseObjectClick,
  setEmissiveBoost,
  type SceneTooltipPayload,
} from './interaction-feedback';
import { createDataLibrary, setLibraryVisualState } from './library.factory';
import { buildOfficeEnvironment } from './office-builder';
import { accentForCode, getPalette } from './theme-palette';
import {
  RENDER_PERF,
  resolveAntialias,
  resolveFpsLogInterval,
  resolvePixelRatio,
  resolvePowerPreference,
  shouldDisableShadows,
  stripCastShadows,
} from './render-performance';
import { applyPresetPalette, loadScenePreset } from './scene-presets';
import type { AgentDeskConfig, AvatarState, ScenePalette, SceneTheme } from './types';
import { createComicDialoguePair } from './ui/comic-dialogue.factory';
import {
  CEO_DOOR_OBSTACLE,
  doorObstacleActive,
  segmentCrossesObstacle,
  type DoorAccessState,
  type NavigationObstacle,
} from './navigation.types';
import {
  createTownHallTable,
  type LivingOfficeRuntime,
} from './village-life.factory';
import {
  CHIEF_OF_STAFF_COUNCIL_SPOT,
  CHIEF_OF_STAFF_SCENIC_ID,
  PLAYER_START,
  TOWN_HALL_TABLE,
  VILLAGE_GUARDRAIL_LINE,
  chiefOfStaffLine,
  circleHitsBox,
  directorTalkLine,
  dispatchTaskForRow,
  isDoubleTap,
  nearestPoint,
  townHallSeatForRow,
  workerTalkLine,
  type DispatchTask,
} from './village-behaviour';
import { activeDoorObstacles, findPath } from './pathfinding';
import {
  createSpeechBubble,
  disposeSpeechBubble,
  fadeBubbleIn,
  fadeBubbleOut,
  setBubbleText,
  tickBubbleFade,
} from './ui/speech-bubble.factory';

const CEO_POS = new THREE.Vector3(CEO_LAYOUT.x, CEO_LAYOUT.y, CEO_LAYOUT.z);
/** Wait spot in front of the glass door (+x side of CEO office). */
const DOOR_WAIT_POS = new THREE.Vector3(-7.5, 0, 0);
const WAIT_POS = DOOR_WAIT_POS;
/** Hold point before the glass door when it is closed. */
const DOOR_HOLD_POS = new THREE.Vector3(-5.8, 0, 0);

const TASK_STATUSES = new Set(['THINKING', 'PREPARING', 'EXECUTING']);

function ceoOptionsEqual(a: CeoOfficeOptions, b: CeoOfficeOptions): boolean {
  if (a === b) return true;
  if (a.companyName !== b.companyName) return false;
  if (a.ownerLabel !== b.ownerLabel) return false;
  if (a.logoUrl !== b.logoUrl) return false;
  const ba = a.branding;
  const bb = b.branding;
  if (ba === bb) return true;
  if (!ba || !bb) return ba == null && bb == null;
  return (
    ba.themePreset === bb.themePreset &&
    ba.primaryColor === bb.primaryColor &&
    ba.secondaryColor === bb.secondaryColor &&
    ba.accentColor === bb.accentColor &&
    ba.carpetStyle === bb.carpetStyle &&
    ba.carpetText === bb.carpetText
  );
}

interface AgentRuntime {
  config: AgentDeskConfig;
  desk: THREE.Group;
  avatar: THREE.Group;
  focusRing: THREE.Group;
  home: THREE.Vector3;
  state: AvatarState;
  path: THREE.Vector3[];
  pathIndex: number;
  walkT: number;
  taskBubble: THREE.Sprite | null;
  dialogueAgent: THREE.Sprite | null;
  dialogueCeo: THREE.Sprite | null;
  approvalMarker: THREE.Mesh | null;
  leds: THREE.Group;
}

interface LibraryRuntime {
  entity: WorkspaceEntity;
  group: THREE.Group;
}

interface AvatarParts {
  head?: THREE.Object3D;
  body?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
}

function avatarParts(avatar: THREE.Object3D): AvatarParts {
  return (avatar.userData['parts'] as AvatarParts | undefined) ?? {};
}

/** Marcheur « village » : un avatar assis détaché de son bureau, qui marche puis se rassoit. */
interface VillageWalker {
  avatar: THREE.Group;
  seatParent: THREE.Object3D;
  seatPos: THREE.Vector3;
  seatRotY: number;
  seatScale: number;
  path: THREE.Vector3[];
  seg: number;
  speed: number;
  phase: number;
  mode: 'report-out' | 'report-return' | 'meeting-out' | 'meeting-return' | 'dispatch-out' | 'dispatch-return' | 'at-meeting';
  rowId: number;
  startAt: number;
  pauseUntil: number;
  finalRotY?: number;
  onArrive?: (walker: VillageWalker) => void;
  afterPause?: (walker: VillageWalker) => void;
}

/** Bulle de dialogue du village (« talk to everyone »), suivie sur sa cible. */
interface VillageBubble {
  sprite: THREE.Sprite;
  target: THREE.Object3D;
  color: string;
  until: number;
  yOffset: number;
  fading: boolean;
}

/** Flux de tâche du chef d'état-major : appel → directeur → ouvrier → rapport. */
interface VillageDispatch {
  rowId: number;
  chief: ScenicRuntime;
  worker: RowAgentRuntime;
  task: DispatchTask;
  phase: 'calling' | 'directing' | 'working' | 'reporting';
  phaseUntil: number;
  walker: VillageWalker | null;
}

interface VillageTalkCandidate {
  id: string;
  kind: 'chief-of-staff' | 'director' | 'worker' | 'staff';
  x: number;
  z: number;
  label: string;
  department: string;
  accent: string;
  avatar: THREE.Group;
  leds: THREE.Group | null;
}

function wrapAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(current: number, target: number, t: number): number {
  return current + wrapAngle(target - current) * Math.min(1, Math.max(0, t));
}

type PickKind = 'agent' | 'library' | 'ceo' | 'bell' | 'scenic' | 'centralizer' | 'totem' | 'row-desk' | 'player' | 'jarvis-hoop';
type JarvisHoopCallback = (scopedId: string) => void;
type SelectKind = 'agent' | 'ceo' | 'library' | 'bell' | 'row-desk';
type SelectCallback = (kind: SelectKind, id?: string) => void;
type ApprovalSceneCallback = (event: 'agent-moving' | 'agent-at-door' | 'bell-click', agentId?: string) => void;
type TooltipCallback = (payload: SceneTooltipPayload) => void;

export class OfficeSceneManager {
  private readonly host: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private controls: OrbitControls | null = null;
  private clock = new THREE.Clock();
  private animId = 0;
  private theme: SceneTheme = 'SOLARPUNK';
  private palette: ScenePalette = getPalette('SOLARPUNK');
  private agents: AgentRuntime[] = [];
  private libraries: LibraryRuntime[] = [];
  private scenic: ScenicRuntime[] = [];
  private rowAgents: RowAgentRuntime[] = [];
  private nihaoLedSnapshot: NihaoLedSnapshot | null = null;
  private fpsFrameCount = 0;
  private fpsAccumMs = 0;
  private centralizers: CentralizerRuntime[] = [];
  private totems: THREE.Group[] = [];
  private ceoGroup: THREE.Group | null = null;
  private ceoDoorParts: CeoDoorParts | null = null;
  private ceoAvatar: THREE.Group | null = null;
  private ceoOfficeState: CeoOfficeState | null = null;
  private bellHovered = false;
  private hoveredCeo = false;
  private bellRingUntil = 0;
  private selectCb: SelectCallback | null = null;
  private jarvisCb: JarvisHoopCallback | null = null;
  private ceoJarvisHoop: THREE.Group | null = null;
  private approvalCb: ApprovalSceneCallback | null = null;
  private focusCb: SelectCallback | null = null;
  private tooltipCb: TooltipCallback | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private reducedMotion = false;
  private motionMq: MediaQueryList | null = null;
  private readonly onMotionChange = (): void => {
    this.reducedMotion = this.motionMq?.matches ?? false;
  };
  private disposed = false;
  private rebuilding = false;
  private bubblesEnabled = true;
  private ceoOptions: CeoOfficeOptions = {};

  // --- Village (canvas) : joueur, chef d'état-major, marcheurs, conseil ---
  private livingOffice: LivingOfficeRuntime | null = null;
  private playerGroup: THREE.Group | null = null;
  private playerAvatar: THREE.Group | null = null;
  private playerRing: THREE.Mesh | null = null;
  private playerFacing = Math.PI / 2;
  private playerPhase = 0;
  private villageActive = false;
  private villageNow = 0;
  private readonly villageKeys = new Set<string>();
  private lastTalkKeyAt = 0;
  private walkers: VillageWalker[] = [];
  private villageBubbles: VillageBubble[] = [];
  private memberDeskObstacles: NavigationObstacle[] = [];
  private playerObstacles: NavigationObstacle[] = [];
  private townHallTable: THREE.Group | null = null;
  private chiefOfStaff: ScenicRuntime | null = null;
  private chiefPostHidden = false;
  private chiefPhoneRaisedUntil = 0;
  private chiefFollowPath: THREE.Vector3[] | null = null;
  private chiefFollowSeg = 0;
  private chiefFollowPhase = 0;
  private chiefFollowReplanAt = 0;
  private meetingActive = false;
  private meetingArrived = 0;
  private dispatch: VillageDispatch | null = null;
  private dispatchCycle = 0;
  private reportCursor = 0;
  private nextReportAt = 16;
  private headLook: { avatar: THREE.Group; baseRotY: number; until: number } | null = null;
  private passiveLookAt = 0;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();

  private yaw = 0;
  private targetYaw = 0;
  private orbitRadius = 18;
  private orbitHeight = 11;
  private lookAtTarget = new THREE.Vector3(-1, 0.5, 0);
  private lookAtCurrent = new THREE.Vector3(-1, 0.5, 0);
  private focusOrbitRadius: number | null = null;
  private desiredCameraPos: THREE.Vector3 | null = null;
  private homeFraming: RoomCameraFraming | null = null;
  private minOrbitRadius = 10;
  private maxOrbitRadius = 48;
  private dragMoved = false;
  private pointerDownX = 0;
  /** Hover différé : au plus un raycast par frame (F-05), dernière position. */
  private pendingHover: { x: number; y: number } | null = null;
  private pointerDownY = 0;

  private hoveredAgentId: string | null = null;
  private hoveredLibraryId: string | null = null;
  private hoveredScenicId: string | null = null;
  private hoveredRowDeskId: string | null = null;
  private selectedAgentId: string | null = null;
  private selectedLibraryId: string | null = null;
  private selectedRowDeskId: string | null = null;
  private keyboardFocusIndex = 0;

  private resizeObserver: ResizeObserver | null = null;
  private readonly onPointerDown = (e: PointerEvent) => this.handlePointerDown(e);
  private readonly onPointerMove = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPointerUp = () => this.handlePointerUp();
  private readonly onClick = (e: MouseEvent) => this.handleClick(e);
  private readonly onVisibility = () => {
    if (!document.hidden) this.clock.getDelta();
  };
  private readonly onVillageKeyDown = (e: KeyboardEvent) => this.handleVillageKeyDown(e);
  private readonly onVillageKeyUp = (e: KeyboardEvent) => {
    this.villageKeys.delete(e.key.toLowerCase());
  };
  private readonly onVillageBlur = () => this.villageKeys.clear();

  constructor(host: HTMLElement) {
    this.host = host;
  }

  init(theme: SceneTheme, agents: AgentDeskConfig[], ceoOptions: CeoOfficeOptions = {}): void {
    if (this.disposed) return;
    this.theme = theme;
    this.palette = applyPresetPalette(getPalette(theme), loadScenePreset());
    this.ceoOptions = ceoOptions;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.motionMq.addEventListener('change', this.onMotionChange);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: resolveAntialias(RENDER_PERF),
        alpha: false,
        powerPreference: resolvePowerPreference(),
      });
      const gl = renderer.getContext();
      if (!gl) throw new Error('WebGL context unavailable');
    } catch (err) {
      throw new Error(`WebGL failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    this.renderer = renderer;
    renderer.setPixelRatio(resolvePixelRatio(RENDER_PERF.maxPixelRatio));
    const shadowsOff = shouldDisableShadows(RENDER_PERF);
    renderer.shadowMap.enabled = !shadowsOff;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = theme === 'SOLARPUNK' ? 0.95 : 1.0;

    const w = this.host.clientWidth || 800;
    const h = this.host.clientHeight || 500;
    renderer.setSize(w, h);
    this.host.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(CAMERA_DEFAULT_FOV, w / h, 0.15, 180);
    this.orbitRadius = 18;
    this.orbitHeight = 11;
    this.yaw = 0.2;
    this.targetYaw = 0.2;
    this.lookAtTarget.set(-1, 0.5, 0);
    this.lookAtCurrent.copy(this.lookAtTarget);
    this.camera.position.set(Math.sin(this.yaw) * this.orbitRadius, this.orbitHeight, Math.cos(this.yaw) * this.orbitRadius);
    this.camera.lookAt(this.lookAtCurrent);

    this.livingOffice = buildOfficeEnvironment(this.scene, this.palette, this.theme);
    this.spawnCeo();
    this.spawnAgents(agents);
    this.spawnLibraries();
    this.spawnScenicWorld();
    this.applyHomeFraming();
    if (this.renderer) {
      this.renderer.setClearColor(this.palette.bg);
    }

    window.addEventListener('keydown', this.onVillageKeyDown);
    window.addEventListener('keyup', this.onVillageKeyUp);
    window.addEventListener('blur', this.onVillageBlur);
    this.host.addEventListener('pointerdown', this.onPointerDown);
    this.host.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    renderer.domElement.addEventListener('click', this.onClick);
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute('role', 'application');
    renderer.domElement.setAttribute(
      'aria-label',
      'AI Office 3D — orbit souris, molette pour zoomer, flèches pour naviguer, Entrée pour sélectionner. ZQSD ou WASD pour marcher, Maj pour courir, T pour parler, double-T pour appeler le chef d\'état-major, R pour réunir le conseil',
    );

    this.setupOrbitControls(renderer);

    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(this.host);

    document.addEventListener('visibilitychange', this.onVisibility);
    this.clock.start();
    this.animate();
  }

  private setupOrbitControls(renderer: THREE.WebGLRenderer): void {
    if (!this.camera) return;
    this.controls?.dispose();
    const controls = new OrbitControls(this.camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.enableZoom = true;
    controls.zoomSpeed = 0.95;
    controls.rotateSpeed = 0.55;
    controls.panSpeed = 0.6;
    controls.minDistance = this.minOrbitRadius;
    controls.maxDistance = this.maxOrbitRadius;
    // Keep camera above the floor; avoid flipping under the room.
    if (this.homeFraming) {
      controls.minPolarAngle = this.homeFraming.minPolarAngle;
      controls.maxPolarAngle = this.homeFraming.maxPolarAngle;
    } else {
      controls.minPolarAngle = 0.18;
      controls.maxPolarAngle = Math.PI * 0.46;
    }
    controls.target.copy(this.lookAtTarget);
    controls.update();
    this.controls = controls;
  }

  setCeoOptions(options: CeoOfficeOptions): void {
    this.applySceneAppearance(this.theme, options);
  }

  setTheme(theme: SceneTheme): void {
    this.applySceneAppearance(theme, this.ceoOptions);
  }

  /** Rebuild only when theme or CEO branding actually changed (prevents Firefox freezes). */
  applySceneAppearance(theme: SceneTheme, options: CeoOfficeOptions): void {
    if (this.disposed) return;
    if (!this.scene) {
      this.theme = theme;
      this.palette = applyPresetPalette(getPalette(theme), loadScenePreset());
      this.ceoOptions = options;
      return;
    }
    const themeChanged = theme !== this.theme;
    const optionsChanged = !ceoOptionsEqual(this.ceoOptions, options);
    if (!themeChanged && !optionsChanged) return;
    if (this.rebuilding) return;

    this.theme = theme;
    this.palette = applyPresetPalette(getPalette(theme), loadScenePreset());
    this.ceoOptions = options;
    if (this.renderer) {
      this.renderer.toneMappingExposure = theme === 'SOLARPUNK' ? 0.95 : 1.0;
    }
    this.rebuildSceneGraph(true);
  }

  setCeoOfficeState(state: CeoOfficeState): void {
    if (this.disposed) return;
    const prev = this.ceoOfficeState;
    if (prev && ceoOfficeStateEqual(prev, state)) return;
    this.ceoOfficeState = state;
    // Ring only on transition into ringing — avoid resetting the timer every effect tick.
    if (state.bellState === 'ringing' && prev?.bellState !== 'ringing') {
      this.bellRingUntil = performance.now() + 2800;
    }
  }

  onApprovalEvent(cb: ApprovalSceneCallback): void {
    this.approvalCb = cb;
  }

  /** Clic sur l'auréole Jarvis d'un agent/assistant : la page scope Jarvis dessus. */
  onJarvisHoop(cb: JarvisHoopCallback): void {
    this.jarvisCb = cb;
  }

  syncAgentStates(agents: AgentDeskConfig[]): void {
    const byId = new Map(agents.map((a) => [a.id, a]));
    for (const runtime of this.agents) {
      const next = byId.get(runtime.config.id);
      if (!next) continue;
      runtime.config = next;
      const wantsCeo = next.status === 'WAITING_APPROVAL';
      if (wantsCeo && (runtime.state === 'SEATED' || runtime.state === 'RETURNING')) {
        this.beginWalkToCeo(runtime);
      } else if (!wantsCeo && (runtime.state === 'WALKING_TO_CEO' || runtime.state === 'WAITING_AT_CEO')) {
        this.beginReturnHome(runtime);
      }
      this.updateAgentRingAccent(runtime);
      this.syncBubblesForAgent(runtime);
    }
  }

  /** Met à jour les LEDs Nihao — vert autonome, rouge validation humaine. */
  syncNihaoLeds(snapshot: NihaoLedSnapshot): void {
    this.nihaoLedSnapshot = snapshot;
    this.applyNihaoLeds();
  }

  /** Animate camera toward an agent desk by code or id. */
  focusAgent(codeOrId: string): void {
    const runtime = this.agents.find(
      (a) => a.config.id === codeOrId || a.config.code === codeOrId,
    );
    if (!runtime || !this.camera) return;
    this.selectedAgentId = runtime.config.id;
    this.selectedLibraryId = null;
    this.selectedRowDeskId = null;
    this.syncKeyboardIndexToSelection();
    this.applySelectionVisuals();
    this.applyRowDeskVisuals();
    this.lookAtTarget.set(runtime.home.x, 1.2, runtime.home.z);
    const dx = runtime.home.x;
    const dz = runtime.home.z;
    this.targetYaw = Math.atan2(dx * 0.15, 12);
    this.yaw = this.targetYaw;
    const focus = Math.hypot(dx, dz) * 0.55 + 8;
    this.focusOrbitRadius = Math.max(
      this.minOrbitRadius,
      Math.min(this.maxOrbitRadius * 0.55, Math.max(10, Math.min(16, focus))),
    );
    this.desiredCameraPos = new THREE.Vector3(
      Math.sin(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.x * 0.15,
      Math.max(6, this.focusOrbitRadius * 0.48),
      Math.cos(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.z * 0.15,
    );
    if (this.reducedMotion) {
      this.lookAtCurrent.copy(this.lookAtTarget);
      this.camera.position.copy(this.desiredCameraPos);
      if (this.controls) {
        this.controls.target.copy(this.lookAtTarget);
        this.controls.update();
      }
      this.desiredCameraPos = null;
    }
  }

  focusLibrary(libraryId: string): void {
    const runtime = this.libraries.find((l) => l.entity.id === libraryId.toUpperCase());
    if (!runtime || !this.camera) return;
    this.selectedLibraryId = runtime.entity.id;
    this.selectedAgentId = null;
    this.selectedRowDeskId = null;
    this.syncKeyboardIndexToSelection();
    this.applySelectionVisuals();
    this.applyRowDeskVisuals();
    const [x, , z] = runtime.entity.position3D;
    this.lookAtTarget.set(x, 1.4, z);
    this.targetYaw = Math.atan2(x * 0.12, 14);
    this.yaw = this.targetYaw;
    this.focusOrbitRadius = Math.max(this.minOrbitRadius, Math.min(14, this.maxOrbitRadius * 0.5));
    this.desiredCameraPos = new THREE.Vector3(
      Math.sin(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.x * 0.12,
      Math.max(6, this.focusOrbitRadius * 0.5),
      Math.cos(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.z * 0.12,
    );
    if (this.reducedMotion) {
      this.lookAtCurrent.copy(this.lookAtTarget);
      this.camera.position.copy(this.desiredCameraPos);
      if (this.controls) {
        this.controls.target.copy(this.lookAtTarget);
        this.controls.update();
      }
      this.desiredCameraPos = null;
    }
  }

  /** Cadre la caméra sur un bureau Nihao (code R{n}A{m}). */
  focusRowDesk(rowDeskId: string): void {
    const runtime = this.rowAgents.find((r) => r.id === rowDeskId);
    if (!runtime || !this.camera) return;
    this.setSelectedRowDesk(rowDeskId);
    const world = new THREE.Vector3();
    runtime.desk.getWorldPosition(world);
    this.lookAtTarget.set(world.x, 1.2, world.z);
    const dx = world.x;
    const dz = world.z;
    this.targetYaw = Math.atan2(dx * 0.12, 12);
    this.yaw = this.targetYaw;
    const focus = Math.hypot(dx, dz) * 0.5 + 9;
    this.focusOrbitRadius = Math.max(
      this.minOrbitRadius,
      Math.min(this.maxOrbitRadius * 0.5, Math.max(9, Math.min(15, focus))),
    );
    this.desiredCameraPos = new THREE.Vector3(
      Math.sin(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.x * 0.12,
      Math.max(5.8, this.focusOrbitRadius * 0.46),
      Math.cos(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.z * 0.12,
    );
    if (this.reducedMotion) {
      this.lookAtCurrent.copy(this.lookAtTarget);
      this.camera.position.copy(this.desiredCameraPos);
      if (this.controls) {
        this.controls.target.copy(this.lookAtTarget);
        this.controls.update();
      }
      this.desiredCameraPos = null;
    }
  }

  /** Cadre la caméra sur le chef d'une équipe Nihao. */
  focusChief(rowId: number): void {
    const scenic = this.scenic.find((s) => s.id === `CHIEF-R${rowId}`);
    if (!scenic || !this.camera) return;
    this.selectedAgentId = null;
    this.selectedLibraryId = null;
    this.selectedRowDeskId = null;
    this.hoveredScenicId = scenic.id;
    this.applySelectionVisuals();
    this.applyRowDeskVisuals();
    const world = new THREE.Vector3();
    scenic.group.getWorldPosition(world);
    this.lookAtTarget.set(world.x, 1.35, world.z);
    const dx = world.x;
    const dz = world.z;
    this.targetYaw = Math.atan2(dx * 0.1, 11);
    this.yaw = this.targetYaw;
    const focus = Math.hypot(dx, dz) * 0.45 + 10;
    this.focusOrbitRadius = Math.max(
      this.minOrbitRadius,
      Math.min(this.maxOrbitRadius * 0.48, Math.max(10, Math.min(16, focus))),
    );
    this.desiredCameraPos = new THREE.Vector3(
      Math.sin(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.x * 0.1,
      Math.max(6.2, this.focusOrbitRadius * 0.5),
      Math.cos(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.z * 0.1,
    );
    if (this.reducedMotion) {
      this.lookAtCurrent.copy(this.lookAtTarget);
      this.camera.position.copy(this.desiredCameraPos);
      if (this.controls) {
        this.controls.target.copy(this.lookAtTarget);
        this.controls.update();
      }
      this.desiredCameraPos = null;
    }
  }

  /** Frame the CEO office / glass door for approval workflows. */
  focusCeo(): void {
    if (!this.camera) return;
    this.selectedAgentId = null;
    this.selectedLibraryId = null;
    this.syncKeyboardIndexToSelection();
    this.applySelectionVisuals();
    this.lookAtTarget.set(CEO_POS.x + 1.2, 1.5, CEO_POS.z);
    this.targetYaw = Math.atan2(-0.35, 1);
    this.yaw = this.targetYaw;
    this.focusOrbitRadius = Math.max(this.minOrbitRadius, Math.min(14, this.maxOrbitRadius * 0.48));
    this.desiredCameraPos = new THREE.Vector3(
      Math.sin(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.x * 0.2,
      Math.max(6.5, this.focusOrbitRadius * 0.52),
      Math.cos(this.yaw) * this.focusOrbitRadius + this.lookAtTarget.z * 0.2,
    );
    if (this.reducedMotion) {
      this.lookAtCurrent.copy(this.lookAtTarget);
      this.camera.position.copy(this.desiredCameraPos);
      if (this.controls) {
        this.controls.target.copy(this.lookAtTarget);
        this.controls.update();
      }
      this.desiredCameraPos = null;
    }
  }

  setSelectedAgent(agentId: string | null): void {
    this.selectedAgentId = agentId;
    if (agentId) this.selectedLibraryId = null;
    this.syncKeyboardIndexToSelection();
    this.applySelectionVisuals();
  }

  setSelectedLibrary(libraryId: string | null): void {
    this.selectedLibraryId = libraryId ? libraryId.toUpperCase() : null;
    if (libraryId) this.selectedAgentId = null;
    this.syncKeyboardIndexToSelection();
    this.applySelectionVisuals();
  }

  clearHover(): void {
    this.hoveredAgentId = null;
    this.hoveredLibraryId = null;
    if (this.hoveredCeo && this.ceoGroup) {
      setEmissiveBoost(this.ceoGroup, false);
    }
    this.hoveredCeo = false;
    this.bellHovered = false;
    this.applySelectionVisuals();
    if (this.renderer) this.renderer.domElement.style.cursor = 'default';
    this.emitTooltipHidden();
  }

  setBubblesEnabled(enabled: boolean): void {
    this.bubblesEnabled = enabled;
    for (const runtime of this.agents) {
      if (!enabled) {
        this.hideAllBubbles(runtime);
      } else {
        this.syncBubblesForAgent(runtime);
      }
    }
    if (!enabled) this.clearVillageBubbles();
  }

  /**
   * Confie une tâche au chef d'état-major : il téléphone au directeur de la
   * prochaine équipe, qui la transmet à un ouvrier (gilet jaune), puis le
   * rapport revient. Une tâche sur trois revient en validation CEO.
   * Appelable depuis la page plus tard ; le clic sur le chef d'état-major
   * dans le canvas déclenche la même chose.
   */
  dispatchTask(label?: string): void {
    if (this.disposed || !this.scene || !this.chiefOfStaff) return;
    if (this.dispatch) {
      this.spawnVillageBubble(
        this.chiefOfStaff.avatar,
        'Une tâche est déjà en cours, patron.',
        this.palette.gold,
        3,
      );
      return;
    }
    const cycle = this.dispatchCycle;
    this.dispatchCycle += 1;
    const rowId = (cycle % 10) + 1;
    const row = NIHAO_ROW_LAYOUTS[rowId - 1];
    if (!row) return;
    const chief = this.scenic.find((s) => s.id === `CHIEF-R${rowId}`);
    if (!chief) return;
    const candidates = this.rowAgents.filter(
      (r) => r.rowId === rowId && !this.walkerForAvatar(r.avatar),
    );
    const worker = candidates[cycle % Math.max(1, candidates.length)] ?? this.rowAgents.find((r) => r.rowId === rowId);
    if (!worker) return;
    const task = dispatchTaskForRow(row.role, cycle, label);
    this.dispatch = {
      rowId,
      chief,
      worker,
      task,
      phase: 'calling',
      phaseUntil: this.villageNow + 1.9,
      walker: null,
    };
    this.chiefPhoneRaisedUntil = this.villageNow + 1.9;
    this.villageActive = true;
    pulseLeds(this.chiefOfStaff.leds, 2200);
    this.spawnVillageBubble(
      this.chiefOfStaff.avatar,
      `J'appelle le directeur ${row.role}…`,
      this.palette.gold,
      2.2,
    );
  }

  /** Réunit (« town hall ») ou disperse le conseil des 10 directeurs. */
  toggleTownHallMeeting(): void {
    if (this.disposed || !this.scene) return;
    if (!this.meetingActive) {
      this.startTownHallMeeting();
    } else {
      this.endTownHallMeeting();
    }
  }

  townHallMeetingActive(): boolean {
    return this.meetingActive;
  }

  /** Parle à la personne la plus proche de « Vous » (touche T de la vidéo). */
  talkToNearest(): void {
    if (this.disposed || !this.scene || !this.playerGroup) return;
    const px = this.playerGroup.position.x;
    const pz = this.playerGroup.position.z;
    const people = this.villageTalkCandidates();
    const nearest = nearestPoint(people, px, pz, 2.8);
    if (!nearest) {
      this.spawnVillageBubble(
        this.playerAvatar ?? this.playerGroup,
        "Approche-toi de quelqu'un, puis T.",
        this.palette.gold,
        3,
      );
      return;
    }
    let line: string;
    if (nearest.kind === 'chief-of-staff') {
      this.chiefPhoneRaisedUntil = this.villageNow + 1.3;
      const directors = people.filter((p) => p.kind === 'director');
      const nearDirector = nearestPoint(directors, px, pz, Number.MAX_SAFE_INTEGER);
      line = chiefOfStaffLine(this.pendingApprovalCount(), nearDirector?.department ?? null);
    } else if (nearest.kind === 'director') {
      line = directorTalkLine(nearest.department, nearest.label);
    } else if (nearest.kind === 'worker') {
      line = workerTalkLine(nearest.label, `${nearest.id}-${nearest.label}`);
    } else {
      line = `${nearest.label} : à votre service, patron.`;
    }
    this.spawnVillageBubble(nearest.avatar, line, nearest.accent, 5);
    this.triggerHeadLook(nearest.avatar, 3.5);
    if (nearest.leds) pulseLeds(nearest.leds, 1600);
  }

  onSelect(cb: SelectCallback): void {
    this.selectCb = cb;
  }

  onFocusChange(cb: SelectCallback): void {
    this.focusCb = cb;
  }

  onTooltip(cb: TooltipCallback): void {
    this.tooltipCb = cb;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animId);
    window.removeEventListener('keydown', this.onVillageKeyDown);
    window.removeEventListener('keyup', this.onVillageKeyUp);
    window.removeEventListener('blur', this.onVillageBlur);
    this.villageKeys.clear();
    this.host.removeEventListener('pointerdown', this.onPointerDown);
    this.host.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.motionMq?.removeEventListener('change', this.onMotionChange);
    this.motionMq = null;
    this.renderer?.domElement.removeEventListener('click', this.onClick);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controls?.dispose();
    this.controls = null;
    this.teardownSceneGraph();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }
    this.camera = null;
    this.scene = null;
    this.selectCb = null;
    this.jarvisCb = null;
    this.ceoJarvisHoop = null;
    this.focusCb = null;
    this.approvalCb = null;
    this.emitTooltipHidden();
    this.tooltipCb = null;
    this.agents = [];
    this.libraries = [];
    this.scenic = [];
    this.rowAgents = [];
    this.centralizers = [];
    this.totems = [];
    this.ceoGroup = null;
    this.ceoDoorParts = null;
    this.ceoAvatar = null;
    this.ceoOfficeState = null;
    this.rebuilding = false;
    this.livingOffice = null;
    this.playerGroup = null;
    this.playerAvatar = null;
    this.playerRing = null;
    this.townHallTable = null;
    this.chiefOfStaff = null;
    this.chiefPostHidden = false;
    this.chiefFollowPath = null;
    this.walkers = [];
    this.villageBubbles = [];
    this.dispatch = null;
    this.meetingActive = false;
    this.meetingArrived = 0;
    this.headLook = null;
    this.memberDeskObstacles = [];
    this.playerObstacles = [];
  }

  private rebuildSceneGraph(preserveCamera = false): void {
    if (!this.scene || this.disposed || this.rebuilding) return;
    this.rebuilding = true;
    try {
      const configs = this.agents.map((a) => a.config);
      const savedCamPos = this.camera?.position.clone() ?? null;
      const savedTarget = this.controls?.target.clone() ?? this.lookAtTarget.clone();
      const savedFocusOrbit = this.focusOrbitRadius;

      this.teardownSceneGraph();
      this.scene.background = new THREE.Color(this.palette.bg);
      this.livingOffice = buildOfficeEnvironment(this.scene, this.palette, this.theme);
      this.spawnCeo();
      this.spawnAgents(configs);
      this.spawnLibraries();
      this.spawnScenicWorld();

      if (preserveCamera && savedCamPos && this.camera && this.controls) {
        this.lookAtTarget.copy(savedTarget);
        this.lookAtCurrent.copy(savedTarget);
        this.controls.target.copy(savedTarget);
        this.camera.position.copy(savedCamPos);
        this.focusOrbitRadius = savedFocusOrbit;
        this.desiredCameraPos = null;
        this.controls.minDistance = this.minOrbitRadius;
        this.controls.maxDistance = this.maxOrbitRadius;
        this.controls.update();
        this.applyHomeFraming(true);
      } else {
        this.applyHomeFraming(false);
      }

      if (this.renderer) {
        this.renderer.setClearColor(this.palette.bg);
      }

      this.applySelectionVisuals();
    } finally {
      this.rebuilding = false;
    }
  }

  private teardownSceneGraph(): void {
    if (!this.scene) return;
    for (const runtime of this.agents) {
      this.disposeAgentBubbles(runtime);
      this.disposeApprovalMarker(runtime);
    }
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Sprite) {
        const sm = obj.material;
        if (sm instanceof THREE.SpriteMaterial) sm.dispose();
      }
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        const m = obj.material;
        if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
        else m?.dispose();
      }
      if (obj instanceof THREE.Light && 'dispose' in obj && typeof (obj as THREE.Light & { dispose?: () => void }).dispose === 'function') {
        (obj as THREE.Light & { dispose: () => void }).dispose();
      }
    });
    while (this.scene.children.length) {
      this.scene.remove(this.scene.children[0]);
    }
    this.agents = [];
    this.libraries = [];
    this.scenic = [];
    this.rowAgents = [];
    this.centralizers = [];
    this.totems = [];
    this.ceoGroup = null;
    this.ceoDoorParts = null;
    this.ceoAvatar = null;
    this.livingOffice = null;
    this.playerGroup = null;
    this.playerAvatar = null;
    this.playerRing = null;
    this.townHallTable = null;
    this.chiefOfStaff = null;
    this.chiefPostHidden = false;
    this.chiefFollowPath = null;
    this.walkers = [];
    this.villageBubbles = [];
    this.dispatch = null;
    this.meetingActive = false;
    this.meetingArrived = 0;
    this.headLook = null;
    this.memberDeskObstacles = [];
    this.playerObstacles = [];
  }

  private spawnCeo(): void {
    if (!this.scene) return;
    this.ceoGroup = createCeoOffice(this.palette, this.ceoOptions, this.theme);
    this.ceoGroup.position.copy(CEO_POS);
    this.ceoGroup.userData['type'] = 'ceo';
    this.ceoDoorParts = (this.ceoGroup.userData['doorParts'] as CeoDoorParts | undefined) ?? null;
    this.ceoAvatar = (this.ceoGroup.userData['ceoAvatar'] as THREE.Group | undefined) ?? null;
    if (this.ceoAvatar) {
      this.ceoJarvisHoop = createJarvisHoop('ceo', this.palette.gold);
      this.ceoAvatar.add(this.ceoJarvisHoop);
    }
    this.scene.add(this.ceoGroup);
  }

  /**
   * Les 11 agents legacy (CRM, VENTES, …) ne sont plus rendus au sol :
   * seuls les 40 bureaux Nihao sur le tapis vert sont affichés en 3D.
   * DESK_BY_CODE reste disponible pour données / pathfinding / tests.
   */
  private spawnAgents(_agents: AgentDeskConfig[]): void {
    this.agents = [];
  }

  private spawnLibraries(): void {
    if (!this.scene) return;
    this.libraries = [];
    for (const entity of DATA_LIBRARIES) {
      const group = createDataLibrary(entity, this.palette);
      const [x, y, z] = entity.position3D;
      group.position.set(x, y, z);
      // Face the room (+z) from the back wall toward the CEO desk.
      group.rotation.y = 0;
      this.scene.add(group);
      this.libraries.push({ entity, group });
    }
  }

  private spawnScenicWorld(): void {
    if (!this.scene) return;
    this.scenic = [];
    this.rowAgents = [];
    this.centralizers = [];
    this.totems = [];

    this.spawnNihaoRowLayout();

    for (const runtime of createCeoStaffAssistants(this.palette)) {
      this.scene.add(runtime.group);
      this.scenic.push(runtime);
    }

    for (const hub of createCentralizers(this.palette, this.theme)) {
      this.scene.add(hub.group);
      this.centralizers.push(hub);
    }

    for (const def of TOTEM_ANIMALS) {
      const animal = createTotemAnimal(def);
      this.scene.add(animal);
      this.totems.push(animal);
    }
    this.applyNihaoLeds();
    this.spawnVillageWorld();
  }

  /** Village (vidéo) : table du conseil, « Vous », obstacles de marche. */
  private spawnVillageWorld(): void {
    if (!this.scene) return;
    this.townHallTable = createTownHallTable(this.palette, this.theme);
    this.scene.add(this.townHallTable);
    this.buildVillageObstacles();
    this.bindChiefOfStaff();
    this.spawnPlayer();
  }

  private spawnPlayer(): void {
    if (!this.scene) return;
    const group = new THREE.Group();
    group.name = 'village-player';
    group.userData['type'] = 'player';

    const avatar = createCartoonAvatar('YOU', this.palette.ceo);
    avatar.userData['type'] = 'player';
    avatar.userData['label'] = 'Vous';
    avatar.userData['department'] = 'Chief Human Officer';
    group.add(avatar);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.46, 36),
      new THREE.MeshBasicMaterial({
        color: this.palette.gold,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    ring.name = 'player-ring';
    group.add(ring);

    const hit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 2, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    hit.position.y = 1;
    hit.userData['type'] = 'player';
    hit.userData['skipBounds'] = true;
    group.add(hit);

    group.position.set(PLAYER_START.x, 0, PLAYER_START.z);
    group.rotation.y = this.playerFacing;
    this.scene.add(group);
    this.playerGroup = group;
    this.playerAvatar = avatar;
    this.playerRing = ring;

    this.spawnVillageBubble(
      avatar,
      'ZQSD / WASD : marcher · T : parler',
      this.palette.gold,
      9,
      2.05,
    );
  }

  private bindChiefOfStaff(): void {
    const chief = this.scenic.find((s) => s.id === CHIEF_OF_STAFF_SCENIC_ID);
    if (!chief) return;
    this.chiefOfStaff = chief;
    attachChiefPhone(chief.avatar);
  }

  private buildVillageObstacles(): void {
    this.memberDeskObstacles = [];
    for (const row of NIHAO_ROW_LAYOUTS) {
      row.agents.forEach((agent, idx) => {
        this.memberDeskObstacles.push({
          id: `desk-${rowDeskCode(row.rowId, idx)}`,
          minX: agent.x - 0.85,
          maxX: agent.x + 0.85,
          minZ: agent.z - 0.85,
          maxZ: agent.z + 0.85,
          active: true,
        });
      });
    }
    const platform: NavigationObstacle = {
      id: 'chief-platform',
      minX: CHIEF_PLATFORM.x - CHIEF_PLATFORM.width / 2,
      maxX: CHIEF_PLATFORM.x + CHIEF_PLATFORM.width / 2,
      minZ: CHIEF_PLATFORM.z - CHIEF_PLATFORM.depth / 2,
      maxZ: CHIEF_PLATFORM.z + CHIEF_PLATFORM.depth / 2,
      active: true,
    };
    const ceoOffice: NavigationObstacle = {
      id: 'ceo-office',
      minX: -13,
      maxX: -6.9,
      minZ: -2.7,
      maxZ: 2.7,
      active: true,
    };
    const table: NavigationObstacle = {
      id: 'town-hall-table',
      minX: TOWN_HALL_TABLE.x - 0.95,
      maxX: TOWN_HALL_TABLE.x + 0.95,
      minZ: TOWN_HALL_TABLE.z - TOWN_HALL_TABLE.length / 2 - 0.2,
      maxZ: TOWN_HALL_TABLE.z + TOWN_HALL_TABLE.length / 2 + 0.2,
      active: true,
    };
    const fountain: NavigationObstacle = {
      id: 'fountain',
      minX: AISLE_X - 1.05,
      maxX: AISLE_X + 1.05,
      minZ: 8.6 - 1.05,
      maxZ: 8.6 + 1.05,
      active: true,
    };
    const hubs: NavigationObstacle[] = CENTRALIZERS.map((hub) => ({
      id: `hub-${hub.id}`,
      minX: hub.x - 0.75,
      maxX: hub.x + 0.75,
      minZ: hub.z - 0.75,
      maxZ: hub.z + 0.75,
      active: true,
    }));
    const libraries: NavigationObstacle[] = DATA_LIBRARIES.map((lib) => ({
      id: `library-${lib.id}`,
      minX: lib.position3D[0]! - 0.9,
      maxX: lib.position3D[0]! + 0.9,
      minZ: lib.position3D[2]! - 0.9,
      maxZ: lib.position3D[2]! + 0.9,
      active: true,
    }));
    this.playerObstacles = [
      ...this.memberDeskObstacles,
      platform,
      ceoOffice,
      table,
      fountain,
      ...hubs,
      ...libraries,
    ];
  }

  /** Obstacles A* pour un marcheur : bureaux membres (− exclus) + zones fixes choisies. */
  private villageNavObstacles(opts: {
    excludeDeskIds?: ReadonlySet<string>;
    includePlatform?: boolean;
    includeTable?: boolean;
  }): NavigationObstacle[] {
    const out: NavigationObstacle[] = [];
    for (const o of this.memberDeskObstacles) {
      if (opts.excludeDeskIds?.has(o.id)) continue;
      out.push({ ...o, active: true });
    }
    for (const o of this.playerObstacles) {
      if (o.id.startsWith('desk-')) continue;
      if (o.id === 'chief-platform' && !opts.includePlatform) continue;
      if (o.id === 'town-hall-table' && !opts.includeTable) continue;
      out.push({ ...o, active: true });
    }
    return out;
  }

  private planVillagePath(
    from: { x: number; z: number },
    to: { x: number; z: number },
    obstacles: NavigationObstacle[],
  ): THREE.Vector3[] {
    const waypoints = findPath({ x: from.x, z: from.z }, { x: to.x, z: to.z }, obstacles);
    if (waypoints.length < 2) {
      return [new THREE.Vector3(from.x, 0, from.z), new THREE.Vector3(to.x, 0, to.z)];
    }
    return waypoints.map((w) => new THREE.Vector3(w.x, 0, w.z));
  }

  private walkerForAvatar(avatar: THREE.Object3D): VillageWalker | null {
    return this.walkers.find((w) => w.avatar === avatar) ?? null;
  }

  private pendingApprovalCount(): number {
    return this.nihaoLedSnapshot?.pendingAgentIds.size ?? 0;
  }

  private villageTalkCandidates(): VillageTalkCandidate[] {
    const out: VillageTalkCandidate[] = [];
    const world = new THREE.Vector3();
    for (const runtime of this.rowAgents) {
      runtime.avatar.getWorldPosition(world);
      out.push({
        id: runtime.id,
        kind: 'worker',
        x: world.x,
        z: world.z,
        label: runtime.label,
        department: runtime.role,
        accent: runtime.color,
        avatar: runtime.avatar,
        leds: runtime.leds,
      });
    }
    for (const scenic of this.scenic) {
      scenic.avatar.getWorldPosition(world);
      const isChief = scenic.id.startsWith('CHIEF-R');
      const rowId = isChief ? Number(scenic.id.slice('CHIEF-R'.length)) : 0;
      const row = NIHAO_ROW_LAYOUTS[rowId - 1];
      out.push({
        id: scenic.id,
        kind: scenic.id === CHIEF_OF_STAFF_SCENIC_ID ? 'chief-of-staff' : isChief ? 'director' : 'staff',
        x: world.x,
        z: world.z,
        label: scenic.name,
        department: row?.role ?? 'Direction',
        accent: row?.color ?? this.palette.gold,
        avatar: scenic.avatar,
        leds: scenic.leds,
      });
    }
    return out;
  }

  /** 10 rangées × 4 agents + plateforme 10 chefs — ajout sans supprimer l'existant. */
  private spawnNihaoRowLayout(): void {
    if (!this.scene) return;
    this.rowAgents = [];

    const platform = createChiefPlatform(this.palette, this.theme);
    if (!RENDER_PERF.nihaoCastShadow) {
      stripCastShadows(platform);
    }
    this.scene.add(platform);

    for (const row of NIHAO_ROW_LAYOUTS) {
      for (const runtime of createAgentRowDesks(row, this.palette)) {
        this.scene.add(runtime.desk);
        this.scene.add(runtime.clickZone);
        this.scene.add(runtime.focusRing);
        this.rowAgents.push(runtime);
      }

      const chief = createChiefDesk(row, this.palette);
      this.scene.add(chief.group);
      this.scenic.push({
        id: chief.id,
        name: row.chief.title,
        role: `${row.role} — ${row.chief.title}`,
        group: chief.group,
        avatar: chief.avatar,
        leds: chief.leds,
        jarvisHoop: chief.jarvisHoop,
      });
    }
  }

  // ------------------------------------------------------------------
  // Village : clavier (ZQSD/WASD + Maj, T parler, double-T appeler, R réunion)
  // ------------------------------------------------------------------

  private handleVillageKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (['z', 'q', 's', 'd', 'w', 'a'].includes(k)) this.villageKeys.add(k);
    if (k === 'shift') this.villageKeys.add('shift');
    if (k === 't' && !e.repeat) {
      const now = performance.now();
      if (isDoubleTap(this.lastTalkKeyAt, now)) {
        this.lastTalkKeyAt = 0;
        this.callChiefOfStaff();
      } else {
        this.lastTalkKeyAt = now;
        this.talkToNearest();
      }
    }
    if (k === 'r' && !e.repeat) this.toggleTownHallMeeting();
  }

  /** Double-T (vidéo) : le chef d'état-major répond où qu'il soit, puis te rejoint. */
  private callChiefOfStaff(): void {
    if (!this.chiefOfStaff || !this.playerGroup) return;
    this.villageActive = true;
    this.chiefPhoneRaisedUntil = this.villageNow + 1.6;
    pulseLeds(this.chiefOfStaff.leds, 2000);
    const directors = this.villageTalkCandidates().filter((p) => p.kind === 'director');
    const near = nearestPoint(
      directors,
      this.playerGroup.position.x,
      this.playerGroup.position.z,
      Number.MAX_SAFE_INTEGER,
    );
    this.spawnVillageBubble(
      this.chiefOfStaff.avatar,
      chiefOfStaffLine(this.pendingApprovalCount(), near?.department ?? null),
      this.palette.gold,
      4.5,
    );
  }

  private playerHitsObstacle(x: number, z: number): boolean {
    return this.playerObstacles.some((o) => circleHitsBox(x, z, 0.35, o));
  }

  /** Déplace « Vous » au clavier, caméra en translation (l'orbit reste à l'utilisateur). */
  private tickPlayer(dt: number): void {
    if (!this.playerGroup || !this.camera || !this.playerAvatar) return;
    const fwdIn = (this.villageKeys.has('z') || this.villageKeys.has('w')) ? 1 : 0;
    const backIn = this.villageKeys.has('s') ? 1 : 0;
    const leftIn = (this.villageKeys.has('q') || this.villageKeys.has('a')) ? 1 : 0;
    const rightIn = this.villageKeys.has('d') ? 1 : 0;
    if (!fwdIn && !backIn && !leftIn && !rightIn) {
      if (!this.reducedMotion) this.animateWalkCycle(this.playerAvatar, this.playerPhase, false);
      return;
    }
    this.camera.getWorldDirection(this.tmpV);
    let fx = this.tmpV.x;
    let fz = this.tmpV.z;
    const fl = Math.hypot(fx, fz);
    if (fl < 0.05) {
      fx = 0;
      fz = -1;
    } else {
      fx /= fl;
      fz /= fl;
    }
    const rx = -fz;
    const rz = fx;
    let mx = fx * (fwdIn - backIn) + rx * (rightIn - leftIn);
    let mz = fz * (fwdIn - backIn) + rz * (rightIn - leftIn);
    const ml = Math.hypot(mx, mz);
    if (ml < 0.01) return;
    mx /= ml;
    mz /= ml;
    const speed = this.villageKeys.has('shift') ? 4.6 : 2.6;
    const group = this.playerGroup;
    const prevX = group.position.x;
    const prevZ = group.position.z;
    const nx = prevX + mx * speed * dt;
    if (!this.playerHitsObstacle(nx, prevZ)) group.position.x = nx;
    const nz = prevZ + mz * speed * dt;
    if (!this.playerHitsObstacle(group.position.x, nz)) group.position.z = nz;
    group.position.x = Math.max(ROOM.minX + 1.2, Math.min(ROOM.maxX - 0.8, group.position.x));
    group.position.z = Math.max(ROOM.minZ + 1.3, Math.min(ROOM.maxZ - 1.2, group.position.z));

    const targetYaw = Math.atan2(mx, mz);
    group.rotation.y = lerpAngle(group.rotation.y, targetYaw, Math.min(1, dt * 9));
    this.playerFacing = group.rotation.y;
    if (!this.reducedMotion) {
      this.playerPhase += dt * speed * 2.7;
      this.animateWalkCycle(this.playerAvatar, this.playerPhase, true);
    }

    const dx = group.position.x - prevX;
    const dz = group.position.z - prevZ;
    if (dx === 0 && dz === 0) return;
    this.villageActive = true;
    this.camera.position.x += dx;
    this.camera.position.z += dz;
    if (this.controls) {
      this.controls.target.x += dx;
      this.controls.target.z += dz;
    }
    this.lookAtTarget.x += dx;
    this.lookAtTarget.z += dz;
    this.lookAtCurrent.x += dx;
    this.lookAtCurrent.z += dz;
    if (this.desiredCameraPos) {
      this.desiredCameraPos.x += dx;
      this.desiredCameraPos.z += dz;
    }
  }

  private animateWalkCycle(avatar: THREE.Group, phase: number, moving: boolean): void {
    const parts = avatarParts(avatar);
    const swing = moving ? Math.sin(phase) : 0;
    const lerpPart = (obj: THREE.Object3D | undefined, target: number) => {
      if (obj) obj.rotation.x += (target - obj.rotation.x) * 0.45;
    };
    lerpPart(parts.leftLeg, swing * 0.55);
    lerpPart(parts.rightLeg, -swing * 0.55);
    lerpPart(parts.leftArm, -swing * 0.4);
    lerpPart(parts.rightArm, swing * 0.4);
    if (parts.body) {
      parts.body.position.y = 0.72 + (moving ? Math.abs(Math.sin(phase)) * 0.035 : 0);
      parts.body.rotation.z = moving ? Math.sin(phase) * 0.03 : 0;
    }
  }

  private resetWalkCycle(avatar: THREE.Group): void {
    const parts = avatarParts(avatar);
    for (const part of [parts.leftLeg, parts.rightLeg, parts.leftArm, parts.rightArm]) {
      if (part) part.rotation.x = 0;
    }
    if (parts.body) {
      parts.body.position.y = 0.72;
      parts.body.rotation.z = 0;
    }
  }

  private tickVillage(dt: number, t: number): void {
    this.livingOffice?.tick(t, this.reducedMotion);
    if (!this.reducedMotion) {
      // Auréoles Jarvis : les constellations orbitent autour de chaque tête.
      for (const runtime of this.rowAgents) runtime.jarvisHoop.rotation.y = t * 0.7;
      for (const scenic of this.scenic) {
        if (scenic.jarvisHoop) scenic.jarvisHoop.rotation.y = t * 0.7;
      }
      if (this.ceoJarvisHoop) this.ceoJarvisHoop.rotation.y = t * 0.7;
    }
    if (this.playerRing) {
      const s = this.reducedMotion ? 1 : 1 + Math.sin(t * 3) * 0.07;
      this.playerRing.scale.set(s, s, 1);
    }
    const centrepiece = this.townHallTable?.userData['centrepiece'] as THREE.Mesh | undefined;
    if (centrepiece && !this.reducedMotion) {
      centrepiece.rotation.y = t * 1.4;
      const m = centrepiece.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = this.meetingActive ? 1.7 : 0.9;
    }
    this.tickWalkers(dt);
    this.tickReports();
    this.tickChiefOfStaff(dt);
    this.tickDispatch();
    this.tickVillageBubbles(dt);
    this.tickHeadLook(dt);
    this.tickPassiveLook();
    this.tickSeatedWorkerIdle(t);
  }

  private tickSeatedWorkerIdle(t: number): void {
    if (this.reducedMotion) return;
    for (const runtime of this.rowAgents) {
      if (runtime.avatar.parent === this.scene) continue;
      const parts = avatarParts(runtime.avatar);
      if (parts.head) {
        parts.head.position.y =
          1.18 + Math.sin(t * 2.1 + runtime.desk.position.x * 1.7 + runtime.desk.position.z) * 0.018;
      }
    }
  }

  // --- Marcheurs assis↔debout ---

  private beginSeatedWalk(cfg: {
    avatar: THREE.Group;
    rowId: number;
    goal: { x: number; z: number; y?: number };
    goalY?: number;
    finalRotY?: number;
    speed?: number;
    mode: VillageWalker['mode'];
    obstacles: NavigationObstacle[];
    clearPoint?: THREE.Vector3;
    startDelay?: number;
    onArrive?: (walker: VillageWalker) => void;
  }): VillageWalker | null {
    if (!this.scene) return null;
    const parent = cfg.avatar.parent;
    if (!parent || parent === this.scene) return null;
    const seatPos = cfg.avatar.position.clone();
    const seatRotY = cfg.avatar.rotation.y;
    const seatScale = cfg.avatar.scale.x;
    const startWorld = cfg.avatar.getWorldPosition(new THREE.Vector3());
    this.scene.attach(cfg.avatar);

    const goalY = cfg.goalY ?? 0;
    const pts = this.planVillagePath(startWorld, cfg.goal, cfg.obstacles);
    pts[0]!.set(startWorld.x, startWorld.y, startWorld.z);
    for (let i = 1; i < pts.length; i++) pts[i]!.y = goalY;
    if (cfg.clearPoint) {
      const cp = new THREE.Vector3(cfg.clearPoint.x, goalY, cfg.clearPoint.z);
      if (cp.distanceTo(pts[0]!) > 0.05) pts.splice(1, 0, cp);
    }
    if (cfg.goal.y !== undefined && pts.length) pts[pts.length - 1]!.y = cfg.goal.y;

    const walker: VillageWalker = {
      avatar: cfg.avatar,
      seatParent: parent,
      seatPos,
      seatRotY,
      seatScale,
      path: pts,
      seg: 0,
      speed: cfg.speed ?? 1.8,
      phase: this.villageNow * 3 + cfg.rowId,
      mode: cfg.mode,
      rowId: cfg.rowId,
      startAt: this.villageNow + (cfg.startDelay ?? 0),
      pauseUntil: 0,
      finalRotY: cfg.finalRotY,
      onArrive: cfg.onArrive,
    };
    this.walkers.push(walker);
    return walker;
  }

  private setWalkerPath(
    walker: VillageWalker,
    goal: { x: number; z: number },
    obstacles: NavigationObstacle[],
    goalY: number,
    finalY?: number,
  ): void {
    const pts = this.planVillagePath(walker.avatar.position, goal, obstacles);
    pts[0]!.set(walker.avatar.position.x, walker.avatar.position.y, walker.avatar.position.z);
    for (let i = 1; i < pts.length; i++) pts[i]!.y = goalY;
    if (finalY !== undefined && pts.length) pts[pts.length - 1]!.y = finalY;
    walker.path = pts;
    walker.seg = 0;
    walker.pauseUntil = 0;
    walker.startAt = this.villageNow;
  }

  private sitBack(walker: VillageWalker): void {
    walker.seatParent.attach(walker.avatar);
    walker.avatar.position.copy(walker.seatPos);
    walker.avatar.rotation.set(0, walker.seatRotY, 0);
    walker.avatar.scale.setScalar(walker.seatScale);
    this.resetWalkCycle(walker.avatar);
    const i = this.walkers.indexOf(walker);
    if (i >= 0) this.walkers.splice(i, 1);
  }

  private removeWalker(walker: VillageWalker): void {
    const i = this.walkers.indexOf(walker);
    if (i >= 0) this.walkers.splice(i, 1);
  }

  private arriveWalker(walker: VillageWalker): void {
    this.resetWalkCycle(walker.avatar);
    if (walker.finalRotY !== undefined) walker.avatar.rotation.y = walker.finalRotY;
    const cb = walker.onArrive;
    walker.onArrive = undefined;
    if (cb) cb(walker);
    else this.removeWalker(walker);
  }

  private tickWalkers(dt: number): void {
    for (const walker of [...this.walkers]) {
      if (!this.walkers.includes(walker)) continue;
      if (walker.mode === 'at-meeting') continue;
      if (this.villageNow < walker.startAt) continue;
      if (this.villageNow < walker.pauseUntil) {
        if (walker.finalRotY !== undefined) {
          walker.avatar.rotation.y = lerpAngle(walker.avatar.rotation.y, walker.finalRotY, Math.min(1, dt * 4));
        }
        continue;
      }
      if (walker.afterPause) {
        const cb = walker.afterPause;
        walker.afterPause = undefined;
        cb(walker);
        continue;
      }
      if (walker.seg >= walker.path.length - 1) {
        this.arriveWalker(walker);
        continue;
      }
      let remaining = walker.speed * dt;
      let arrived = false;
      while (remaining > 0 && walker.seg < walker.path.length - 1) {
        const from = walker.path[walker.seg]!;
        const to = walker.path[walker.seg + 1]!;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dz = to.z - from.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.001) {
          walker.seg++;
          continue;
        }
        const step = Math.min(remaining, dist);
        const f = step / dist;
        walker.avatar.position.x += dx * f;
        walker.avatar.position.y += dy * f;
        walker.avatar.position.z += dz * f;
        walker.avatar.rotation.y = lerpAngle(
          walker.avatar.rotation.y,
          Math.atan2(dx, dz),
          Math.min(1, dt * 10),
        );
        remaining -= step;
        if (step >= dist - 1e-4) {
          walker.avatar.position.set(to.x, to.y, to.z);
          walker.seg++;
          if (walker.seg >= walker.path.length - 1) arrived = true;
        }
      }
      if (arrived) {
        this.arriveWalker(walker);
      } else {
        walker.phase += dt * walker.speed * 2.9;
        if (!this.reducedMotion) this.animateWalkCycle(walker.avatar, walker.phase, true);
      }
    }
  }

  private chiefFrontPoint(rowId: number): { x: number; z: number } {
    const row = NIHAO_ROW_LAYOUTS[rowId - 1]!;
    return {
      x: row.chief.x,
      z: CHIEF_PLATFORM.z + CHIEF_PLATFORM.depth / 2 + 0.95,
    };
  }

  /** Point debout devant le bureau d'un ouvrier (à qui le directeur parle). */
  private workerStandPoint(runtime: RowAgentRuntime): { x: number; z: number } {
    const world = runtime.avatar.getWorldPosition(new THREE.Vector3());
    return { x: world.x, z: world.z + 1.05 };
  }

  // --- Rapports ouvrier → chef (comportement d'équipe, étape 4 vidéo) ---

  private tickReports(): void {
    if (this.reducedMotion || this.meetingActive || this.dispatch || !this.scene) return;
    if (this.villageNow < this.nextReportAt) return;
    if (this.walkers.some((w) => w.mode === 'report-out' || w.mode === 'report-return')) {
      this.nextReportAt = this.villageNow + 4;
      return;
    }
    if (!this.rowAgents.length) return;
    const runtime = this.rowAgents[this.reportCursor % this.rowAgents.length];
    this.reportCursor += 1;
    this.nextReportAt = this.villageNow + 16 + ((this.reportCursor * 5) % 18);
    if (!runtime || this.walkerForAvatar(runtime.avatar)) return;
    this.startWorkerReport(runtime);
  }

  private startWorkerReport(runtime: RowAgentRuntime): void {
    const row = NIHAO_ROW_LAYOUTS[runtime.rowId - 1];
    if (!row) return;
    const goal = this.chiefFrontPoint(runtime.rowId);
    const clear = runtime.avatar.getWorldPosition(new THREE.Vector3());
    clear.z += 0.55;
    const obstacles = this.villageNavObstacles({
      excludeDeskIds: new Set([`desk-${runtime.id}`]),
      includePlatform: true,
      includeTable: true,
    });
    this.beginSeatedWalk({
      avatar: runtime.avatar,
      rowId: runtime.rowId,
      goal,
      goalY: 0,
      speed: 1.7,
      mode: 'report-out',
      clearPoint: clear,
      obstacles,
      onArrive: (walker) => {
        walker.finalRotY = Math.atan2(row.chief.x - goal.x, row.chief.z - goal.z);
        this.spawnVillageBubble(walker.avatar, 'Rapport prêt, chef.', runtime.color, 3);
        pulseLeds(runtime.leds, 1800);
        walker.pauseUntil = this.villageNow + 2.6;
        walker.afterPause = (w2) => {
          w2.mode = 'report-return';
          w2.finalRotY = undefined;
          this.setWalkerPath(w2, { x: clear.x, z: clear.z }, obstacles, 0);
          w2.onArrive = (w3) => this.sitBack(w3);
        };
      },
    });
  }

  // --- Chef d'état-major : il vous suit, téléphone à la main ---

  private tickChiefOfStaff(dt: number): void {
    const chief = this.chiefOfStaff;
    if (!chief || !this.scene) return;
    const following = this.villageActive || this.meetingActive;
    if (following && !this.chiefPostHidden) {
      chief.group.traverse((obj) => {
        if (obj.name === 'staff-rug' || obj.name === 'staff-stand') obj.visible = false;
      });
      this.chiefPostHidden = true;
    }

    if (following) {
      let tx = chief.group.position.x;
      let tz = chief.group.position.z;
      if (this.meetingActive) {
        tx = CHIEF_OF_STAFF_COUNCIL_SPOT.x;
        tz = CHIEF_OF_STAFF_COUNCIL_SPOT.z;
      } else if (this.playerGroup) {
        const f = this.playerFacing;
        tx = this.playerGroup.position.x - Math.sin(f) * 1.25 + Math.cos(f) * 0.85;
        tz = this.playerGroup.position.z - Math.cos(f) * 1.25 - Math.sin(f) * 0.85;
      }
      const dx = tx - chief.group.position.x;
      const dz = tz - chief.group.position.z;
      const dist = Math.hypot(dx, dz);

      if (this.reducedMotion) {
        if (dist > 0.05) chief.group.position.set(tx, 0, tz);
      } else if (dist > 0.55) {
        if (!this.chiefFollowPath || this.villageNow >= this.chiefFollowReplanAt) {
          const obstacles = this.villageNavObstacles({ includePlatform: true, includeTable: true });
          this.chiefFollowPath = this.planVillagePath(chief.group.position, { x: tx, z: tz }, obstacles);
          this.chiefFollowSeg = 0;
          this.chiefFollowReplanAt = this.villageNow + 0.9;
        }
        const speed = dist > 4 ? 3.1 : 2.0;
        let remaining = speed * dt;
        while (remaining > 0 && this.chiefFollowSeg < this.chiefFollowPath.length - 1) {
          const from = this.chiefFollowPath[this.chiefFollowSeg]!;
          const to = this.chiefFollowPath[this.chiefFollowSeg + 1]!;
          const ddx = to.x - from.x;
          const ddz = to.z - from.z;
          const segLen = Math.hypot(ddx, ddz);
          if (segLen < 0.001) {
            this.chiefFollowSeg++;
            continue;
          }
          const step = Math.min(remaining, segLen);
          const f2 = step / segLen;
          chief.group.position.x += ddx * f2;
          chief.group.position.z += ddz * f2;
          chief.group.rotation.y = lerpAngle(
            chief.group.rotation.y,
            Math.atan2(ddx, ddz),
            Math.min(1, dt * 8),
          );
          remaining -= step;
          if (step >= segLen - 1e-4) this.chiefFollowSeg++;
        }
        this.chiefFollowPhase += dt * speed * 2.9;
        this.animateWalkCycle(chief.avatar, this.chiefFollowPhase, true);
      } else {
        this.chiefFollowPath = null;
        this.resetWalkCycle(chief.avatar);
        let faceYaw = chief.group.rotation.y;
        if (this.meetingActive) {
          faceYaw = Math.atan2(TOWN_HALL_TABLE.x - chief.group.position.x, TOWN_HALL_TABLE.z - chief.group.position.z);
        } else if (this.playerGroup) {
          faceYaw = Math.atan2(
            this.playerGroup.position.x - chief.group.position.x,
            this.playerGroup.position.z - chief.group.position.z,
          );
        }
        chief.group.rotation.y = lerpAngle(chief.group.rotation.y, faceYaw, Math.min(1, dt * 5));
      }
    }

    // Bras téléphone : levé pendant l'appel, baissé ensuite (par-dessus le cycle de marche).
    const parts = avatarParts(chief.avatar);
    if (parts.rightArm) {
      const target = this.villageNow < this.chiefPhoneRaisedUntil ? -1.25 : 0;
      parts.rightArm.rotation.x += (target - parts.rightArm.rotation.x) * Math.min(1, dt * 7);
    }
  }

  // --- Flux de tâche : chef d'état-major → directeur → ouvrier → rapport ---

  private tickDispatch(): void {
    const d = this.dispatch;
    if (!d || !this.scene) return;
    const accent = NIHAO_ROW_LAYOUTS[d.rowId - 1]?.color ?? this.palette.gold;

    if (d.phase === 'calling') {
      if (this.villageNow < d.phaseUntil) return;
      d.phase = 'directing';
      if (this.meetingActive || this.reducedMotion || this.walkerForAvatar(d.chief.avatar)) {
        this.spawnVillageBubble(d.chief.avatar, `Bien reçu — ${d.task.label}`, accent, 4);
        this.spawnVillageBubble(d.worker.avatar, d.task.label, d.worker.color, 4);
        pulseLeds(d.worker.leds, 2400);
        d.phase = 'working';
        d.phaseUntil = this.villageNow + 3;
        return;
      }
      const goal = this.workerStandPoint(d.worker);
      const obstacles = this.villageNavObstacles({
        excludeDeskIds: new Set([`desk-${d.worker.id}`]),
      });
      const walker = this.beginSeatedWalk({
        avatar: d.chief.avatar,
        rowId: d.rowId,
        goal,
        goalY: 0,
        speed: 2.05,
        mode: 'dispatch-out',
        obstacles,
        onArrive: (w) => {
          w.finalRotY = Math.atan2(
            d.worker.desk.position.x - goal.x,
            d.worker.desk.position.z - goal.z,
          );
          this.spawnVillageBubble(w.avatar, d.task.label, accent, 4.5);
          this.spawnVillageBubble(d.worker.avatar, "Bien reçu, je m'en occupe.", d.worker.color, 4);
          pulseLeds(d.worker.leds, 2600);
          pulseLeds(d.chief.leds, 1800);
          if (this.dispatch === d) {
            d.phase = 'working';
            d.phaseUntil = this.villageNow + 4.5;
          }
          w.pauseUntil = this.villageNow + 2.2;
          w.afterPause = (w2) => {
            w2.mode = 'dispatch-return';
            w2.finalRotY = undefined;
            const seatWorld = w2.seatParent.localToWorld(w2.seatPos.clone());
            this.setWalkerPath(w2, { x: seatWorld.x, z: seatWorld.z }, obstacles, 0, seatWorld.y);
            w2.onArrive = (w3) => this.sitBack(w3);
          };
        },
      });
      d.walker = walker;
      if (!walker) {
        d.phase = 'working';
        d.phaseUntil = this.villageNow + 2;
      }
      return;
    }

    if (d.phase === 'directing') {
      if (d.walker && !this.walkers.includes(d.walker)) {
        d.phase = 'working';
        d.phaseUntil = this.villageNow + 2;
      }
      return;
    }

    if (d.phase === 'working') {
      if (this.villageNow < d.phaseUntil) return;
      d.phase = 'reporting';
      d.phaseUntil = this.villageNow + 2.6;
      if (d.task.requiresApproval) {
        this.spawnVillageBubble(d.chief.avatar, 'Rapport prêt — validation CEO requise.', '#EF4444', 4.5);
        pulseLeds(d.chief.leds, 3000);
        this.bellRingUntil = performance.now() + 2800;
      } else {
        this.spawnVillageBubble(d.chief.avatar, 'Rapport prêt — dossier bouclé.', accent, 4);
      }
      if (this.chiefOfStaff) {
        this.chiefPhoneRaisedUntil = this.villageNow + 2.2;
        this.spawnVillageBubble(this.chiefOfStaff.avatar, VILLAGE_GUARDRAIL_LINE, this.palette.gold, 4);
      }
      return;
    }

    if (this.villageNow >= d.phaseUntil) this.dispatch = null;
  }

  // --- Conseil (« town hall ») : les directeurs prennent leur chaise attitrée ---

  private startTownHallMeeting(): void {
    if (this.walkers.some((w) => w.mode.startsWith('report') || w.mode.startsWith('dispatch'))) {
      if (this.chiefOfStaff) {
        this.spawnVillageBubble(
          this.chiefOfStaff.avatar,
          'Un instant — les équipes sont en déplacement.',
          this.palette.gold,
          3.5,
        );
      }
      return;
    }
    this.meetingActive = true;
    this.meetingArrived = 0;
    if (this.townHallTable) pulseObjectClick(this.townHallTable, this.reducedMotion);
    if (this.chiefOfStaff) {
      this.spawnVillageBubble(this.chiefOfStaff.avatar, 'Je réunis le conseil, patron.', this.palette.gold, 4);
    }
    const obstacles = this.villageNavObstacles({ includeTable: true });
    let idx = 0;
    for (const row of NIHAO_ROW_LAYOUTS) {
      const chief = this.scenic.find((s) => s.id === `CHIEF-R${row.rowId}`);
      if (!chief) continue;
      const seat = townHallSeatForRow(row.rowId);
      const delay = idx * 0.45;
      idx += 1;
      if (this.reducedMotion) {
        const parent = chief.avatar.parent;
        const seatParent = parent;
        if (!seatParent || !this.scene) continue;
        const seatPos = chief.avatar.position.clone();
        const seatRotY = chief.avatar.rotation.y;
        const seatScale = chief.avatar.scale.x;
        this.scene.attach(chief.avatar);
        chief.avatar.position.set(seat.x, 0.45, seat.z);
        chief.avatar.rotation.set(0, seat.rotY, 0);
        this.walkers.push({
          avatar: chief.avatar,
          seatParent,
          seatPos,
          seatRotY,
          seatScale,
          path: [],
          seg: 0,
          speed: 0,
          phase: 0,
          mode: 'at-meeting',
          rowId: row.rowId,
          startAt: 0,
          pauseUntil: 0,
        });
        this.meetingArrived += 1;
        continue;
      }
      this.beginSeatedWalk({
        avatar: chief.avatar,
        rowId: row.rowId,
        goal: { x: seat.x, z: seat.z, y: 0.45 },
        goalY: 0,
        finalRotY: seat.rotY,
        speed: 1.9,
        mode: 'meeting-out',
        obstacles,
        startDelay: delay,
        onArrive: (w) => {
          w.mode = 'at-meeting';
          this.meetingArrived += 1;
          if (this.meetingArrived === 10) {
            const host = this.scenic.find((s) => s.id === 'CHIEF-R1');
            if (host) {
              this.spawnVillageBubble(host.avatar, 'Conseil réuni — à vous, patron.', this.palette.gold, 5);
            }
          }
        },
      });
    }
    if (this.reducedMotion) {
      const host = this.scenic.find((s) => s.id === 'CHIEF-R1');
      if (host) {
        this.spawnVillageBubble(host.avatar, 'Conseil réuni — à vous, patron.', this.palette.gold, 5);
      }
    }
  }

  private endTownHallMeeting(): void {
    this.meetingActive = false;
    if (this.chiefOfStaff) {
      this.spawnVillageBubble(
        this.chiefOfStaff.avatar,
        'Conseil terminé — tout le monde à son poste.',
        this.palette.gold,
        4,
      );
    }
    const obstacles = this.villageNavObstacles({ includeTable: true });
    for (const walker of [...this.walkers]) {
      if (walker.mode !== 'at-meeting') continue;
      if (this.reducedMotion) {
        this.sitBack(walker);
        continue;
      }
      const seatWorld = walker.seatParent.localToWorld(walker.seatPos.clone());
      walker.mode = 'meeting-return';
      walker.finalRotY = undefined;
      this.setWalkerPath(walker, { x: seatWorld.x, z: seatWorld.z }, obstacles, 0, seatWorld.y);
      walker.onArrive = (w) => this.sitBack(w);
    }
  }

  // --- Bulles village + regards (« tout le monde vous regarde passer ») ---

  private spawnVillageBubble(
    target: THREE.Object3D,
    text: string,
    color: string,
    duration = 4.5,
    yOffset = 2.15,
  ): void {
    if (!this.scene || !this.bubblesEnabled || !text) return;
    const existing = this.villageBubbles.find((b) => b.target === target);
    if (existing) {
      setBubbleText(existing.sprite, text, color);
      existing.color = color;
      existing.until = this.villageNow + duration;
      existing.yOffset = yOffset;
      existing.fading = false;
      fadeBubbleIn(existing.sprite, this.reducedMotion);
      return;
    }
    if (this.villageBubbles.length >= 6) {
      const old = this.villageBubbles.shift();
      if (old) {
        this.scene.remove(old.sprite);
        disposeSpeechBubble(old.sprite);
      }
    }
    const sprite = createSpeechBubble(text, color);
    const world = target.getWorldPosition(new THREE.Vector3());
    sprite.position.set(world.x, world.y + yOffset, world.z);
    this.scene.add(sprite);
    fadeBubbleIn(sprite, this.reducedMotion);
    this.villageBubbles.push({
      sprite,
      target,
      color,
      until: this.villageNow + duration,
      yOffset,
      fading: false,
    });
  }

  private clearVillageBubbles(): void {
    for (const b of this.villageBubbles) {
      this.scene?.remove(b.sprite);
      disposeSpeechBubble(b.sprite);
    }
    this.villageBubbles = [];
  }

  private tickVillageBubbles(dt: number): void {
    for (let i = this.villageBubbles.length - 1; i >= 0; i--) {
      const b = this.villageBubbles[i]!;
      if (this.villageNow >= b.until && !b.fading) {
        b.fading = true;
        fadeBubbleOut(b.sprite, this.reducedMotion);
        b.until = this.villageNow + 0.4;
      }
      if (b.fading && this.villageNow >= b.until) {
        this.scene?.remove(b.sprite);
        disposeSpeechBubble(b.sprite);
        this.villageBubbles.splice(i, 1);
        continue;
      }
      b.target.getWorldPosition(this.tmpV);
      b.sprite.position.set(this.tmpV.x, this.tmpV.y + b.yOffset, this.tmpV.z);
      tickBubbleFade(b.sprite, dt);
    }
  }

  private triggerHeadLook(avatar: THREE.Group, duration: number): void {
    const parent = avatar.parent;
    if (!parent || parent === this.scene) return;
    if (avatar.userData['villageBaseRotY'] === undefined) {
      avatar.userData['villageBaseRotY'] = avatar.rotation.y;
    }
    this.headLook = {
      avatar,
      baseRotY: avatar.userData['villageBaseRotY'] as number,
      until: this.villageNow + duration,
    };
  }

  private tickHeadLook(dt: number): void {
    const hl = this.headLook;
    if (!hl) return;
    const avatar = hl.avatar;
    if (!avatar.parent || avatar.parent === this.scene) {
      this.headLook = null;
      return;
    }
    const active = this.villageNow < hl.until && !!this.playerGroup;
    let targetLocal = hl.baseRotY;
    if (active && this.playerGroup) {
      avatar.parent.getWorldQuaternion(this.tmpQ);
      const fwd = this.tmpV2.set(0, 0, 1).applyQuaternion(this.tmpQ);
      const parentYaw = Math.atan2(fwd.x, fwd.z);
      avatar.getWorldPosition(this.tmpV);
      const yawToPlayer = Math.atan2(
        this.playerGroup.position.x - this.tmpV.x,
        this.playerGroup.position.z - this.tmpV.z,
      );
      const delta = wrapAngle(yawToPlayer - parentYaw - hl.baseRotY);
      const clamped = Math.max(-0.7, Math.min(0.7, delta));
      targetLocal = hl.baseRotY + clamped;
    }
    avatar.rotation.y = lerpAngle(avatar.rotation.y, targetLocal, Math.min(1, dt * 6));
    if (!active && Math.abs(wrapAngle(targetLocal - avatar.rotation.y)) < 0.02) {
      avatar.rotation.y = hl.baseRotY;
      this.headLook = null;
    }
  }

  private tickPassiveLook(): void {
    if (!this.villageActive || !this.playerGroup) return;
    if (this.headLook && this.villageNow < this.headLook.until) return;
    if (this.villageNow < this.passiveLookAt) return;
    this.passiveLookAt = this.villageNow + 0.35;
    const people = this.villageTalkCandidates().filter(
      (p) => !this.walkerForAvatar(p.avatar) && p.avatar.parent !== this.scene,
    );
    const near = nearestPoint(people, this.playerGroup.position.x, this.playerGroup.position.z, 3.4);
    if (near) this.triggerHeadLook(near.avatar, 1.3);
  }

  setSelectedRowDesk(rowDeskId: string | null): void {
    this.selectedRowDeskId = rowDeskId;
    if (rowDeskId) {
      this.selectedAgentId = null;
      this.selectedLibraryId = null;
    }
    this.applyRowDeskVisuals();
  }

  private navObstacles(): ReturnType<typeof activeDoorObstacles> {
    return activeDoorObstacles(this.isCeoDoorBlocking(), CEO_DOOR_OBSTACLE, []);
  }

  private beginWalkToCeo(runtime: AgentRuntime): void {
    this.approvalCb?.('agent-moving', runtime.config.id);
    if (this.reducedMotion) {
      runtime.avatar.position.copy(WAIT_POS);
      runtime.state = 'WAITING_AT_CEO';
      runtime.path = [];
      this.onAgentArrivedAtDoor(runtime);
      this.syncBubblesForAgent(runtime);
      return;
    }
    const doorClosed = this.isCeoDoorBlocking();
    const goal = doorClosed ? DOOR_HOLD_POS : WAIT_POS;
    const obstacles = this.navObstacles();
    const waypoints = findPath(
      { x: runtime.avatar.position.x, z: runtime.avatar.position.z },
      { x: goal.x, z: goal.z },
      obstacles,
    );
    runtime.path = waypoints.length
      ? waypoints.map((w) => new THREE.Vector3(w.x, 0, w.z))
      : [runtime.avatar.position.clone(), goal.clone()];
    runtime.pathIndex = 0;
    runtime.walkT = 0;
    runtime.state = 'WALKING_TO_CEO';
    this.syncApprovalMarker(runtime, true);
  }

  private isCeoDoorBlocking(): boolean {
    const doorState = (this.ceoOfficeState?.doorState ?? 'closed') as DoorAccessState;
    return doorObstacleActive(doorState);
  }

  /** When door opens, agent waiting at hold point continues to the CEO door. */
  private resumeWalkToCeoIfDoorOpen(runtime: AgentRuntime): void {
    if (runtime.state !== 'WALKING_TO_CEO' && runtime.state !== 'WAITING_AT_CEO') return;
    if (this.isCeoDoorBlocking()) return;
    const atHold =
      runtime.avatar.position.distanceToSquared(DOOR_HOLD_POS) < 0.35 ||
      (runtime.path.length === 0 && runtime.avatar.position.x < -5.5);
    if (!atHold && runtime.state !== 'WAITING_AT_CEO') return;
    runtime.path = [runtime.avatar.position.clone(), WAIT_POS.clone()];
    runtime.pathIndex = 0;
    runtime.walkT = 0;
    runtime.state = 'WALKING_TO_CEO';
  }

  private beginReturnHome(runtime: AgentRuntime): void {
    this.clearDialogueBubbles(runtime);
    this.syncApprovalMarker(runtime, false);
    runtime.avatar.userData['doorNotified'] = false;
    if (this.reducedMotion) {
      runtime.avatar.position.copy(runtime.home);
      runtime.state = 'SEATED';
      runtime.path = [];
      this.syncBubblesForAgent(runtime);
      return;
    }
    const obstacles = this.navObstacles();
    const waypoints = findPath(
      { x: runtime.avatar.position.x, z: runtime.avatar.position.z },
      { x: runtime.home.x, z: runtime.home.z },
      obstacles,
    );
    runtime.path = waypoints.length
      ? waypoints.map((w) => new THREE.Vector3(w.x, 0, w.z))
      : [
          runtime.avatar.position.clone(),
          new THREE.Vector3(AISLE_X, 0, 0),
          new THREE.Vector3(AISLE_X, 0, runtime.home.z),
          runtime.home.clone(),
        ];
    runtime.pathIndex = 0;
    runtime.walkT = 0;
    runtime.state = 'RETURNING';
  }

  private syncBubblesForAgent(runtime: AgentRuntime): void {
    if (!this.scene || !this.bubblesEnabled) {
      this.hideAllBubbles(runtime);
      return;
    }

    const status = runtime.config.status;
    const accent = accentForCode(runtime.config.code);

    if (status === 'WAITING_APPROVAL' || runtime.state === 'WAITING_AT_CEO' || runtime.state === 'WALKING_TO_CEO') {
      this.clearTaskBubble(runtime);
      const agentText =
        runtime.config.dialogueText ||
        runtime.config.pendingTitle ||
        `${runtime.config.name || runtime.config.code} : proposition`;
      const ceoText = 'Examiner la proposition';

      if (!runtime.dialogueAgent || !runtime.dialogueCeo) {
        this.clearDialogueBubbles(runtime);
        const pair = createComicDialoguePair(agentText, ceoText);
        runtime.dialogueAgent = pair.agentBubble;
        runtime.dialogueCeo = pair.ceoBubble;
        this.scene.add(pair.agentBubble);
        this.scene.add(pair.ceoBubble);
      } else {
        setBubbleText(runtime.dialogueAgent, agentText, accent);
        setBubbleText(runtime.dialogueCeo, ceoText, this.palette.ceo);
      }

      // Show agent bubble while walking / waiting; CEO reply when waiting
      fadeBubbleIn(runtime.dialogueAgent, this.reducedMotion);
      if (runtime.state === 'WAITING_AT_CEO') {
        fadeBubbleIn(runtime.dialogueCeo, this.reducedMotion);
      } else if (runtime.dialogueCeo) {
        fadeBubbleOut(runtime.dialogueCeo, this.reducedMotion);
      }
      return;
    }

    this.clearDialogueBubbles(runtime);

    if (TASK_STATUSES.has(status) && runtime.config.bubbleText) {
      if (!runtime.taskBubble) {
        runtime.taskBubble = createSpeechBubble(runtime.config.bubbleText, accent);
        this.scene.add(runtime.taskBubble);
      } else {
        setBubbleText(runtime.taskBubble, runtime.config.bubbleText, accent);
      }
      fadeBubbleIn(runtime.taskBubble, this.reducedMotion);
    } else {
      this.clearTaskBubble(runtime);
    }
  }

  private hideAllBubbles(runtime: AgentRuntime): void {
    if (runtime.taskBubble) fadeBubbleOut(runtime.taskBubble, this.reducedMotion);
    if (runtime.dialogueAgent) fadeBubbleOut(runtime.dialogueAgent, this.reducedMotion);
    if (runtime.dialogueCeo) fadeBubbleOut(runtime.dialogueCeo, this.reducedMotion);
  }

  private clearTaskBubble(runtime: AgentRuntime): void {
    if (!runtime.taskBubble) return;
    if (this.scene) this.scene.remove(runtime.taskBubble);
    disposeSpeechBubble(runtime.taskBubble);
    runtime.taskBubble = null;
  }

  private clearDialogueBubbles(runtime: AgentRuntime): void {
    if (runtime.dialogueAgent) {
      if (this.scene) this.scene.remove(runtime.dialogueAgent);
      disposeSpeechBubble(runtime.dialogueAgent);
      runtime.dialogueAgent = null;
    }
    if (runtime.dialogueCeo) {
      if (this.scene) this.scene.remove(runtime.dialogueCeo);
      disposeSpeechBubble(runtime.dialogueCeo);
      runtime.dialogueCeo = null;
    }
  }

  private disposeAgentBubbles(runtime: AgentRuntime): void {
    this.clearTaskBubble(runtime);
    this.clearDialogueBubbles(runtime);
  }

  private disposeApprovalMarker(runtime: AgentRuntime): void {
    if (!runtime.approvalMarker) return;
    if (this.scene) this.scene.remove(runtime.approvalMarker);
    runtime.approvalMarker.geometry.dispose();
    const m = runtime.approvalMarker.material;
    if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
    else m.dispose();
    runtime.approvalMarker = null;
  }

  private syncApprovalMarker(runtime: AgentRuntime, visible: boolean): void {
    if (!this.scene) return;
    const waiting =
      visible &&
      (runtime.config.status === 'WAITING_APPROVAL' ||
        runtime.state === 'WAITING_AT_CEO' ||
        runtime.state === 'WALKING_TO_CEO');
    if (!waiting) {
      this.disposeApprovalMarker(runtime);
      return;
    }
    const accent = accentForCode(runtime.config.code);
    if (!runtime.approvalMarker) {
      runtime.approvalMarker = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.12, 0),
        new THREE.MeshStandardMaterial({
          color: accent,
          emissive: accent,
          emissiveIntensity: 0.65,
          metalness: 0.2,
          roughness: 0.35,
          transparent: true,
          opacity: 0.92,
        }),
      );
      runtime.approvalMarker.userData['type'] = 'approval-marker';
      this.scene.add(runtime.approvalMarker);
    }
    const mat = runtime.approvalMarker.material;
    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.opacity = 0.98;
      mat.emissiveIntensity = 0.78;
    }
    runtime.approvalMarker.position.set(
      runtime.avatar.position.x,
      runtime.avatar.position.y + 1.65,
      runtime.avatar.position.z,
    );
  }

  private onAgentArrivedAtDoor(runtime: AgentRuntime): void {
    if (runtime.avatar.userData['doorNotified']) return;
    runtime.avatar.userData['doorNotified'] = true;
    this.approvalCb?.('agent-at-door', runtime.config.id);
    if (this.ceoDoorParts) {
      triggerBellPress(this.ceoDoorParts);
    }
    this.bellRingUntil = performance.now() + 2800;
    this.syncApprovalMarker(runtime, true);
  }

  private positionBubbles(runtime: AgentRuntime): void {
    const av = runtime.avatar.position;
    if (runtime.taskBubble) {
      runtime.taskBubble.position.set(av.x, av.y + 2.1, av.z);
    }
    if (runtime.dialogueAgent) {
      runtime.dialogueAgent.position.set(av.x + 0.3, av.y + 2.15, av.z);
    }
    if (runtime.dialogueCeo) {
      runtime.dialogueCeo.position.set(CEO_POS.x + 1.2, 2.4, CEO_POS.z + 0.8);
    }
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.animId = requestAnimationFrame(this.animate);
    if (document.hidden) return;
    if (!this.renderer || !this.scene || !this.camera) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    this.villageNow += dt;
    this.tickPlayer(dt);

    // Programmatic camera focus vs user OrbitControls (do not fight pan/orbit).
    const programmaticFocus =
      this.desiredCameraPos != null ||
      this.lookAtCurrent.distanceToSquared(this.lookAtTarget) > 0.0004;

    if (programmaticFocus) {
      this.lookAtCurrent.lerp(this.lookAtTarget, Math.min(1, dt * 3.2));
      if (this.desiredCameraPos && this.camera) {
        this.camera.position.lerp(this.desiredCameraPos, Math.min(1, dt * 2.8));
        if (this.camera.position.distanceTo(this.desiredCameraPos) < 0.08) {
          this.camera.position.copy(this.desiredCameraPos);
          this.desiredCameraPos = null;
        }
      }
      if (this.controls) {
        this.controls.target.copy(this.lookAtCurrent);
      }
    } else if (this.controls) {
      this.lookAtCurrent.copy(this.controls.target);
      this.lookAtTarget.copy(this.controls.target);
    }

    if (this.controls) {
      this.controls.minDistance = this.minOrbitRadius;
      this.controls.maxDistance = this.maxOrbitRadius;
      this.controls.update();
    } else if (this.camera) {
      this.camera.lookAt(this.lookAtCurrent);
    }

    for (const runtime of this.agents) {
      this.resumeWalkToCeoIfDoorOpen(runtime);
      this.updateAgent(runtime, dt, t);
      this.positionBubbles(runtime);
      if (runtime.taskBubble) tickBubbleFade(runtime.taskBubble, dt);
      if (runtime.dialogueAgent) tickBubbleFade(runtime.dialogueAgent, dt);
      if (runtime.dialogueCeo) tickBubbleFade(runtime.dialogueCeo, dt);
      if (runtime.approvalMarker) {
        runtime.approvalMarker.position.x = runtime.avatar.position.x;
        runtime.approvalMarker.position.z = runtime.avatar.position.z;
        if (!this.reducedMotion) {
          runtime.approvalMarker.rotation.y += dt * 2.2;
          runtime.approvalMarker.position.y =
            runtime.avatar.position.y + 1.65 + Math.sin(t * 4 + runtime.home.x) * 0.06;
        } else {
          runtime.approvalMarker.position.y = runtime.avatar.position.y + 1.65;
        }
      }

      // Keep floor ring locked under the desk (XZ)
      runtime.focusRing.position.x = runtime.desk.position.x;
      runtime.focusRing.position.y = 0.035;
      runtime.focusRing.position.z = runtime.desk.position.z;
      const ringState =
        runtime.config.id === this.selectedAgentId
          ? 'selected'
          : runtime.config.id === this.hoveredAgentId
            ? 'hover'
            : 'idle';
      const visual = resolveAgentVisualStatus(runtime.config.status);
      const activityBoost = visual === 'busy' || visual === 'validation';
      if (!this.reducedMotion || ringState !== 'idle' || activityBoost) {
        setFocusRingState(runtime.focusRing, ringState, t, {
          activityBoost,
          reducedMotion: this.reducedMotion,
        });
      }
    }

    for (const lib of this.libraries) {
      const target = (lib.group.userData['targetScale'] as number) ?? 1;
      const cur = lib.group.scale.x;
      const next = cur + (target - cur) * Math.min(1, dt * 10);
      lib.group.scale.setScalar(next);
      if (!this.reducedMotion) {
        lib.group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || !obj.userData['dataScroll']) return;
          const phase = (obj.userData['scrollPhase'] as number) ?? 0;
          if (obj.userData['scrollAxis'] === 'x') {
            obj.position.x = Math.sin(t * 1.8 + phase) * 0.12;
          } else {
            obj.position.z = 0.12 + Math.sin(t * 2.1 + phase) * 0.04;
          }
        });
      }
    }

    for (const scenic of this.scenic) {
      tickLedPair(scenic.leds, t, this.reducedMotion);
      const parts = scenic.avatar.userData['parts'] as { head?: THREE.Object3D } | undefined;
      if (parts?.head && !this.reducedMotion) {
        parts.head.position.y = 1.18 + Math.sin(t * 2.1 + scenic.group.position.x) * 0.02;
      }
    }
    this.tickVillage(dt, t);
    for (const hub of this.centralizers) {
      tickCentralizer(hub.group, t, this.reducedMotion);
    }
    for (const totem of this.totems) {
      tickTotem(totem, dt, t, this.reducedMotion);
    }
    for (const runtime of this.agents) {
      this.syncAgentLeds(runtime);
      tickLedPair(runtime.leds, t, this.reducedMotion);
    }
    this.applyNihaoLeds();
    for (const runtime of this.rowAgents) {
      tickLedPair(runtime.leds, t, this.reducedMotion);
    }

    // CEO office door, bell, avatar states
    if (this.ceoDoorParts && this.ceoOfficeState) {
      const bellState =
        performance.now() < this.bellRingUntil
          ? 'ringing'
          : this.bellHovered
            ? 'hovered'
            : this.ceoOfficeState.bellState;
      updateCeoDoorVisuals(
        this.ceoDoorParts,
        this.ceoOfficeState.doorState,
        this.palette,
        t,
        this.reducedMotion,
      );
      updateCeoBellVisuals(this.ceoDoorParts, bellState, this.palette, t, this.reducedMotion);
    }
    if (this.ceoAvatar && this.ceoOfficeState) {
      updateCeoAvatarVisuals(
        this.ceoAvatar,
        this.ceoOfficeState.ceoStatus,
        this.palette,
        t,
        this.reducedMotion,
      );
    }
    const wallScreen = this.ceoGroup?.userData['wallScreen'] as THREE.Mesh | undefined;
    if (wallScreen?.material instanceof THREE.MeshStandardMaterial && this.ceoOfficeState) {
      const reviewing = this.ceoOfficeState.ceoStatus === 'reviewing';
      wallScreen.material.emissiveIntensity = reviewing ? 0.45 + Math.sin(t * 3) * 0.12 : 0.25;
    }

    // Soft wait-ring pulse
    if (this.ceoGroup && !this.reducedMotion) {
      this.ceoGroup.children.forEach((child) => {
        if (child instanceof THREE.Mesh && child.geometry instanceof THREE.RingGeometry) {
          const s = 1 + Math.sin(t * 2.2) * 0.04;
          child.scale.set(s, s, 1);
        }
      });
    }

    // Data stream bob
    if (!this.reducedMotion) {
      const streams = this.scene.getObjectByName('data-streams');
      streams?.children.forEach((child) => {
        const phase = (child.userData['streamPhase'] as number) ?? 0;
        child.position.y = 0.22 + Math.sin(t * 2.5 + phase) * 0.08;
      });
    }

    if (this.pendingHover) {
      this.updateHoverFromPointer(this.pendingHover.x, this.pendingHover.y);
      this.pendingHover = null;
    }

    this.renderer.render(this.scene, this.camera);

    const fpsLogInterval = resolveFpsLogInterval();
    if (fpsLogInterval > 0) {
      this.fpsAccumMs += dt * 1000;
      this.fpsFrameCount += 1;
      if (this.fpsFrameCount >= fpsLogInterval) {
        const avgFps = (this.fpsFrameCount / this.fpsAccumMs) * 1000;
        console.debug(`[nihao-3d] avg FPS: ${avgFps.toFixed(1)}`);
        this.fpsFrameCount = 0;
        this.fpsAccumMs = 0;
      }
    }
  };

  private updateAgent(runtime: AgentRuntime, dt: number, t: number): void {
    const parts = runtime.avatar.userData['parts'] as
      | { head?: THREE.Object3D; body?: THREE.Object3D }
      | undefined;

    if (runtime.state === 'WALKING_TO_CEO' || runtime.state === 'RETURNING') {
      this.stepPath(runtime, dt);
      if (parts?.head && !this.reducedMotion) {
        parts.head.position.y = 1.18 + Math.sin(t * 10) * 0.025;
      }
      if (parts?.body && !this.reducedMotion) {
        parts.body.rotation.z = Math.sin(t * 8) * 0.04;
      }
      return;
    }

    if (!this.reducedMotion) {
      if (parts?.head) {
        parts.head.position.y = 1.18 + Math.sin(t * 2.4 + runtime.home.x) * 0.02;
      }
      if (parts?.body) {
        parts.body.rotation.y = Math.sin(t * 1.2 + runtime.home.z) * 0.05;
      }
      runtime.avatar.rotation.y = Math.sin(t * 0.7 + runtime.home.x) * 0.08;
    }

    if (runtime.state === 'WAITING_AT_CEO') {
      runtime.avatar.lookAt(CEO_POS.x + 2.5, 1.2, CEO_POS.z);
    } else if (runtime.state === 'SEATED') {
      runtime.avatar.rotation.y += (Math.PI - runtime.avatar.rotation.y) * 0.05;
    }
  }

  private stepPath(runtime: AgentRuntime, dt: number): void {
    if (runtime.path.length < 2) {
      const nextState: AvatarState = runtime.state === 'RETURNING' ? 'SEATED' : 'WAITING_AT_CEO';
      runtime.state = nextState;
      if (nextState === 'WAITING_AT_CEO') {
        this.onAgentArrivedAtDoor(runtime);
      }
      this.syncBubblesForAgent(runtime);
      return;
    }
    const from = runtime.path[runtime.pathIndex];
    const to = runtime.path[runtime.pathIndex + 1];
    if (!from || !to) {
      runtime.state = runtime.state === 'RETURNING' ? 'SEATED' : 'WAITING_AT_CEO';
      this.syncBubblesForAgent(runtime);
      return;
    }

    const dist = from.distanceTo(to);
    const speed = 1.8;
    const step = (dt * speed) / Math.max(dist, 0.001);
    const nextWalkT = runtime.walkT + step;

    if (
      runtime.state === 'WALKING_TO_CEO' &&
      this.isCeoDoorBlocking() &&
      segmentCrossesObstacle(
        { x: from.x, z: from.z },
        { x: to.x, z: to.z },
        { ...CEO_DOOR_OBSTACLE, active: true },
      )
    ) {
      runtime.avatar.position.copy(DOOR_HOLD_POS);
      runtime.path = [];
      runtime.walkT = 0;
      return;
    }

    runtime.walkT = nextWalkT;

    if (runtime.walkT >= 1) {
      runtime.avatar.position.copy(to);
      runtime.pathIndex += 1;
      runtime.walkT = 0;
      if (runtime.pathIndex >= runtime.path.length - 1) {
        const arrivingAtDoor = runtime.state !== 'RETURNING';
        const atHold =
          arrivingAtDoor &&
          this.isCeoDoorBlocking() &&
          to.distanceToSquared(DOOR_HOLD_POS) < 0.5;
        if (atHold) {
          runtime.path = [];
          return;
        }
        runtime.state = runtime.state === 'RETURNING' ? 'SEATED' : 'WAITING_AT_CEO';
        runtime.path = [];
        if (runtime.state === 'SEATED') {
          runtime.avatar.position.copy(runtime.home);
        } else if (arrivingAtDoor) {
          this.onAgentArrivedAtDoor(runtime);
        }
        this.syncBubblesForAgent(runtime);
      }
      return;
    }

    runtime.avatar.position.lerpVectors(from, to, runtime.walkT);
    const dir = to.clone().sub(from);
    if (dir.lengthSq() > 0.0001) {
      const ang = Math.atan2(dir.x, dir.z);
      runtime.avatar.rotation.y = ang;
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.dragMoved = false;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
  }

  private handlePointerMove(e: PointerEvent): void {
    if ((e.buttons & 1) === 1) {
      if (Math.abs(e.clientX - this.pointerDownX) + Math.abs(e.clientY - this.pointerDownY) > 6) {
        this.dragMoved = true;
        this.focusOrbitRadius = null;
        this.desiredCameraPos = null;
      }
      return;
    }
    this.pendingHover = { x: e.clientX, y: e.clientY };
  }

  private handlePointerUp(): void {
    // click handler uses dragMoved; OrbitControls owns the camera drag
  }

  private handleClick(e: MouseEvent): void {
    if (!this.renderer || !this.camera || !this.scene || !this.selectCb) return;
    if (this.dragMoved) return;

    const hit = this.pickInteractive(e.clientX, e.clientY);
    if (!hit) return;

    if (hit.kind === 'jarvis-hoop' && hit.id) {
      // Auréole cliquée : Jarvis se scope sur l'entité, sélection inchangée.
      this.jarvisCb?.(hit.id);
      return;
    }
    if (hit.kind === 'ceo') {
      if (this.ceoGroup) pulseObjectClick(this.ceoGroup, this.reducedMotion);
      this.selectedAgentId = null;
      this.selectedLibraryId = null;
      this.applySelectionVisuals();
      this.selectCb('ceo');
      return;
    }
    if (hit.kind === 'bell') {
      if (this.ceoDoorParts?.bellButton) {
        pulseObjectClick(this.ceoDoorParts.bellButton, this.reducedMotion);
      }
      if (this.ceoDoorParts) triggerBellPress(this.ceoDoorParts);
      this.bellRingUntil = performance.now() + 1800;
      this.approvalCb?.('bell-click');
      this.selectCb('bell');
      return;
    }
    if (hit.kind === 'agent' && hit.id) {
      const runtime = this.agents.find((a) => a.config.id === hit.id);
      if (runtime) {
        pulseObjectClick(runtime.desk, this.reducedMotion);
        pulseObjectClick(runtime.avatar, this.reducedMotion);
        pulseLeds(runtime.leds);
      }
      this.selectedAgentId = hit.id;
      this.selectedLibraryId = null;
      this.selectedRowDeskId = null;
      this.syncKeyboardIndexToSelection();
      this.applySelectionVisuals();
      this.applyRowDeskVisuals();
      this.focusAgent(hit.id);
      this.selectCb('agent', hit.id);
      return;
    }
    if (hit.kind === 'row-desk' && hit.id) {
      const runtime = this.rowAgents.find((r) => r.id === hit.id);
      if (runtime) {
        pulseObjectClick(runtime.desk, this.reducedMotion);
        pulseObjectClick(runtime.avatar, this.reducedMotion);
        pulseLeds(runtime.leds);
      }
      this.selectedRowDeskId = hit.id;
      this.selectedAgentId = null;
      this.selectedLibraryId = null;
      this.applySelectionVisuals();
      this.applyRowDeskVisuals();
      this.selectCb('row-desk', hit.id);
      return;
    }
    if (hit.kind === 'player') {
      if (this.playerGroup) pulseObjectClick(this.playerGroup, this.reducedMotion);
      this.callChiefOfStaff();
      return;
    }
    if (hit.kind === 'scenic' && hit.id) {
      const scenic = this.scenic.find((s) => s.id === hit.id);
      if (scenic) {
        pulseObjectClick(scenic.group, this.reducedMotion);
        pulseLeds(scenic.leds);
      }
      this.hoveredScenicId = hit.id;
      if (hit.id === CHIEF_OF_STAFF_SCENIC_ID) {
        // Clic sur le chef d'état-major : confier une tâche (étape 5 vidéo).
        this.dispatchTask();
        return;
      }
      if (this.meetingActive && hit.id.startsWith('CHIEF-R') && scenic) {
        // En conseil : cliquer un directeur lui parle directement (étape 6 vidéo).
        const rowId = Number(hit.id.slice('CHIEF-R'.length));
        const dept = NIHAO_ROW_LAYOUTS[rowId - 1]?.role ?? scenic.role;
        this.spawnVillageBubble(
          scenic.avatar,
          directorTalkLine(dept, scenic.name),
          NIHAO_ROW_LAYOUTS[rowId - 1]?.color ?? this.palette.gold,
          5,
        );
      }
      return;
    }
    if (hit.kind === 'centralizer' && hit.id) {
      const hub = this.centralizers.find((c) => c.id === hit.id);
      if (hub) pulseObjectClick(hub.group, this.reducedMotion);
      // Table du conseil / hubs qui la bornent : réunir ou disperser (étape 6 vidéo).
      this.toggleTownHallMeeting();
      return;
    }
    if (hit.kind === 'totem') {
      const totem = this.totems.find((t) => t.userData['totemKind'] === hit.id);
      if (totem) pulseObjectClick(totem, this.reducedMotion);
      return;
    }
    if (hit.kind === 'library' && hit.id) {
      const lib = this.libraries.find((l) => l.entity.id === hit.id);
      if (lib) pulseObjectClick(lib.group, this.reducedMotion);
      this.selectedLibraryId = hit.id;
      this.selectedAgentId = null;
      this.syncKeyboardIndexToSelection();
      this.applySelectionVisuals();
      this.focusLibrary(hit.id);
      this.selectCb('library', hit.id);
    }
  }

  /** Public entry for page-level keyboard forwarding. */
  navigateWithKey(key: string, e?: KeyboardEvent): void {
    const targets = this.focusableTargets();
    if (!targets.length) return;

    if (key === 'ArrowRight' || key === 'ArrowDown') {
      e?.preventDefault();
      this.keyboardFocusIndex = (this.keyboardFocusIndex + 1) % targets.length;
      this.activateKeyboardFocus(targets[this.keyboardFocusIndex]!, false);
      return;
    }
    if (key === 'ArrowLeft' || key === 'ArrowUp') {
      e?.preventDefault();
      this.keyboardFocusIndex = (this.keyboardFocusIndex - 1 + targets.length) % targets.length;
      this.activateKeyboardFocus(targets[this.keyboardFocusIndex]!, false);
      return;
    }
    if (key === 'Enter' || key === ' ') {
      e?.preventDefault();
      const current = targets[this.keyboardFocusIndex];
      if (current) this.activateKeyboardFocus(current, true);
    }
  }

  private focusableTargets(): Array<{ kind: 'agent' | 'library' | 'ceo' | 'bell'; id: string }> {
    const list: Array<{ kind: 'agent' | 'library' | 'ceo' | 'bell'; id: string }> = [
      { kind: 'ceo', id: 'ceo' },
      { kind: 'bell', id: 'bell' },
    ];
    for (const a of this.agents) {
      list.push({ kind: 'agent', id: a.config.id });
    }
    for (const lib of this.libraries) {
      list.push({ kind: 'library', id: lib.entity.id });
    }
    return list;
  }

  private activateKeyboardFocus(
    target: { kind: 'agent' | 'library' | 'ceo' | 'bell'; id: string },
    commit: boolean,
  ): void {
    if (target.kind === 'ceo' || target.kind === 'bell') {
      this.hoveredAgentId = null;
      this.hoveredLibraryId = null;
      this.selectedAgentId = null;
      this.selectedLibraryId = null;
      this.hoveredCeo = target.kind === 'ceo';
      this.bellHovered = target.kind === 'bell';
      if (this.ceoGroup) setEmissiveBoost(this.ceoGroup, this.hoveredCeo);
      this.applySelectionVisuals();
      this.focusCeo();
      this.focusCb?.(target.kind);
      if (commit && this.selectCb) this.selectCb(target.kind);
      return;
    }
    if (this.hoveredCeo && this.ceoGroup) {
      setEmissiveBoost(this.ceoGroup, false);
    }
    this.hoveredCeo = false;
    this.bellHovered = false;
    if (target.kind === 'agent') {
      this.hoveredAgentId = target.id;
      this.hoveredLibraryId = null;
      this.selectedAgentId = target.id;
      this.selectedLibraryId = null;
      this.applySelectionVisuals();
      this.focusAgent(target.id);
      this.focusCb?.('agent', target.id);
      if (commit && this.selectCb) this.selectCb('agent', target.id);
      return;
    }
    this.hoveredLibraryId = target.id;
    this.hoveredAgentId = null;
    this.selectedLibraryId = target.id;
    this.selectedAgentId = null;
    this.applySelectionVisuals();
    this.focusLibrary(target.id);
    this.focusCb?.('library', target.id);
    if (commit && this.selectCb) this.selectCb('library', target.id);
  }

  private syncKeyboardIndexToSelection(): void {
    const targets = this.focusableTargets();
    const idx = targets.findIndex((t) => {
      if (this.selectedAgentId && t.kind === 'agent' && t.id === this.selectedAgentId) return true;
      if (this.selectedLibraryId && t.kind === 'library' && t.id === this.selectedLibraryId) return true;
      return false;
    });
    if (idx >= 0) this.keyboardFocusIndex = idx;
  }

  private updateHoverFromPointer(clientX: number, clientY: number): void {
    if (!this.renderer) return;
    const hit = this.pickInteractive(clientX, clientY);
    let nextAgent: string | null = null;
    let nextLib: string | null = null;
    let nextRowDesk: string | null = null;
    const nextCeo = hit?.kind === 'ceo';
    const nextBell = hit?.kind === 'bell';
    if (hit?.kind === 'agent') nextAgent = hit.id ?? null;
    if (hit?.kind === 'library') nextLib = hit.id ?? null;
    if (hit?.kind === 'row-desk') nextRowDesk = hit.id ?? null;
    const nextScenic = hit?.kind === 'scenic' ? hit.id ?? null : null;

    this.emitTooltip(hit, clientX, clientY);

    const pointerHit =
      !!nextAgent ||
      !!nextLib ||
      !!nextRowDesk ||
      nextCeo ||
      nextBell ||
      !!nextScenic ||
      hit?.kind === 'centralizer' ||
      hit?.kind === 'player' ||
      hit?.kind === 'totem';
    this.renderer.domElement.style.cursor = pointerHit ? 'pointer' : 'default';

    if (
      nextAgent === this.hoveredAgentId &&
      nextLib === this.hoveredLibraryId &&
      nextRowDesk === this.hoveredRowDeskId &&
      nextScenic === this.hoveredScenicId &&
      nextCeo === this.hoveredCeo &&
      nextBell === this.bellHovered
    ) {
      return;
    }

    this.hoveredAgentId = nextAgent;
    this.hoveredLibraryId = nextLib;
    this.hoveredRowDeskId = nextRowDesk;
    this.hoveredScenicId = nextScenic;
    this.bellHovered = nextBell;
    if (nextCeo !== this.hoveredCeo) {
      this.hoveredCeo = nextCeo;
      if (this.ceoGroup) setEmissiveBoost(this.ceoGroup, nextCeo);
    }
    this.applySelectionVisuals();
    this.applyRowDeskVisuals();
  }

  private emitTooltip(
    hit: { kind: PickKind; id?: string } | null,
    clientX: number,
    clientY: number,
  ): void {
    if (!this.tooltipCb || !this.renderer) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      this.emitTooltipHidden();
      return;
    }
    const ndcX = (clientX - rect.left) / rect.width;
    const ndcY = (clientY - rect.top) / rect.height;
    if (!hit) {
      this.tooltipCb({ kind: null, title: '', ndcX, ndcY, visible: false });
      return;
    }
    if (hit.kind === 'jarvis-hoop') {
      this.tooltipCb({
        kind: 'agent',
        title: 'Jarvis',
        subtitle: 'Cliquer · mode Jarvis',
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'agent' && hit.id) {
      const runtime = this.agents.find((a) => a.config.id === hit.id);
      const name = runtime?.config.name || runtime?.config.code || hit.id;
      const visual = resolveAgentVisualStatus(runtime?.config.status ?? 'AVAILABLE');
      this.tooltipCb({
        kind: 'agent',
        title: name,
        subtitle: statusLabelFr(visual),
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'row-desk' && hit.id) {
      const runtime = this.rowAgents.find((r) => r.id === hit.id);
      const resolved = resolveRowDeskCode(hit.id);
      const jobTitle =
        runtime?.label ??
        (runtime?.avatar.userData['jobTitle'] as string | undefined) ??
        resolved?.title ??
        'Bureau agent';
      const pole =
        runtime?.role ??
        (runtime?.avatar.userData['department'] as string | undefined) ??
        resolved?.pole ??
        '';
      this.tooltipCb({
        kind: 'agent',
        title: jobTitle,
        subtitle: pole ? `${pole} · ${jobTitle}` : 'Bureau agent',
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'library' && hit.id) {
      const lib = this.libraries.find((l) => l.entity.id === hit.id);
      this.tooltipCb({
        kind: 'library',
        title: lib?.entity.label ?? hit.id,
        subtitle: 'Bientôt',
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'ceo') {
      this.tooltipCb({
        kind: 'ceo',
        title: this.ceoOptions.ownerLabel || 'Bureau CEO',
        subtitle: 'Bureau direction',
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'bell') {
      this.tooltipCb({
        kind: 'bell',
        title: 'Sonnette — validations',
        subtitle: 'Ouvrir les validations',
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'player') {
      this.tooltipCb({
        kind: 'player',
        title: 'Vous — Chief Human Officer',
        subtitle: 'ZQSD/WASD marcher · Maj courir · T parler · R conseil',
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'scenic' && hit.id) {
      const scenic = this.scenic.find((s) => s.id === hit.id);
      this.tooltipCb({
        kind: 'scenic',
        title: scenic?.name ?? hit.id,
        subtitle:
          hit.id === CHIEF_OF_STAFF_SCENIC_ID
            ? 'Clique : confier une tâche · Double-T : l\'appeler · Il te suit'
            : scenic?.role ?? 'Assistant',
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'centralizer' && hit.id) {
      const hub = this.centralizers.find((c) => c.id === hit.id);
      this.tooltipCb({
        kind: 'centralizer',
        title: hit.id === 'hub-table' ? 'Table du conseil' : hub?.name ?? 'Centralisateur',
        subtitle: this.meetingActive
          ? 'Cliquer : disperser le conseil'
          : 'Cliquer : réunir les directeurs (R)',
        ndcX,
        ndcY,
        visible: true,
      });
      return;
    }
    if (hit.kind === 'totem') {
      const totem = this.totems.find((t) => t.userData['totemKind'] === hit.id);
      this.tooltipCb({
        kind: 'totem',
        title: (totem?.userData['label'] as string) || 'Totem',
        subtitle: 'Animal totem',
        ndcX,
        ndcY,
        visible: true,
      });
    }
  }

  private emitTooltipHidden(): void {
    this.tooltipCb?.({ kind: null, title: '', ndcX: 0, ndcY: 0, visible: false });
  }

  private pickInteractive(
    clientX: number,
    clientY: number,
  ): { kind: PickKind; id?: string } | null {
    if (!this.renderer || !this.camera || !this.scene) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const targets: THREE.Object3D[] = [];
    for (const a of this.agents) {
      targets.push(a.focusRing, a.desk, a.avatar);
    }
    for (const r of this.rowAgents) {
      targets.push(r.clickZone, r.focusRing, r.desk, r.avatar);
    }
    for (const lib of this.libraries) {
      targets.push(lib.group);
    }
    for (const s of this.scenic) {
      targets.push(s.group);
    }
    for (const hub of this.centralizers) {
      targets.push(hub.group);
    }
    if (this.townHallTable) targets.push(this.townHallTable);
    if (this.playerGroup) targets.push(this.playerGroup);
    for (const totem of this.totems) {
      targets.push(totem);
    }
    if (this.ceoGroup) targets.push(this.ceoGroup);
    if (this.ceoDoorParts?.bellButton) targets.push(this.ceoDoorParts.bellButton);

    const hits = this.raycaster.intersectObjects(targets, true);
    if (!hits.length) return null;

    let obj: THREE.Object3D | null = hits[0].object;
    while (obj) {
      if (obj.userData['type'] === 'jarvis-hoop') {
        return { kind: 'jarvis-hoop', id: obj.userData['jarvisId'] as string };
      }
      if (obj.userData['type'] === 'player') return { kind: 'player' };
      if (obj.userData['type'] === 'ceo-bell') return { kind: 'bell' };
      if (obj.userData['type'] === 'ceo') return { kind: 'ceo' };
      if (obj.userData['type'] === 'library' && obj.userData['libraryId']) {
        return { kind: 'library', id: obj.userData['libraryId'] as string };
      }
      if (obj.userData['libraryId']) {
        return { kind: 'library', id: obj.userData['libraryId'] as string };
      }
      if (obj.userData['scenicId']) {
        return { kind: 'scenic', id: obj.userData['scenicId'] as string };
      }
      if (obj.userData['centralizerId']) {
        return { kind: 'centralizer', id: obj.userData['centralizerId'] as string };
      }
      if (obj.userData['type'] === 'totem') {
        return { kind: 'totem', id: obj.userData['totemKind'] as string };
      }
      if (obj.userData['rowDeskId']) {
        return { kind: 'row-desk', id: obj.userData['rowDeskId'] as string };
      }
      if (obj.userData['agentId']) {
        return { kind: 'agent', id: obj.userData['agentId'] as string };
      }
      obj = obj.parent;
    }
    return null;
  }

  private applySelectionVisuals(): void {
    for (const runtime of this.agents) {
      const state =
        runtime.config.id === this.selectedAgentId
          ? 'selected'
          : runtime.config.id === this.hoveredAgentId
            ? 'hover'
            : 'idle';
      const visual = resolveAgentVisualStatus(runtime.config.status);
      const activityBoost = visual === 'busy' || visual === 'validation';
      setFocusRingState(runtime.focusRing, state, this.clock.elapsedTime, {
        activityBoost,
        reducedMotion: this.reducedMotion,
      });
    }
    for (const lib of this.libraries) {
      const state =
        lib.entity.id === this.selectedLibraryId
          ? 'selected'
          : lib.entity.id === this.hoveredLibraryId
            ? 'hover'
            : 'idle';
      setLibraryVisualState(lib.group, state);
    }
  }

  private applyRowDeskVisuals(): void {
    for (const runtime of this.rowAgents) {
      const state =
        runtime.id === this.selectedRowDeskId
          ? 'selected'
          : runtime.id === this.hoveredRowDeskId
            ? 'hover'
            : 'idle';
      setFocusRingState(runtime.focusRing, state, this.clock.elapsedTime, {
        reducedMotion: this.reducedMotion,
      });
      const zoneMat = runtime.clickZone.material;
      if (zoneMat instanceof THREE.MeshBasicMaterial) {
        zoneMat.opacity =
          state === 'selected' ? 0.38 : state === 'hover' ? 0.32 : 0.22;
      }
      setDeskLabelVisible(runtime.hoverLabel, state === 'hover' || state === 'selected');
    }
    this.applyScenicHoverLabels();
  }

  private applyScenicHoverLabels(): void {
    for (const scenic of this.scenic) {
      let label: THREE.Sprite | null = null;
      scenic.group.traverse((obj) => {
        if (obj.name === 'desk-hover-label' && obj instanceof THREE.Sprite) {
          label = obj;
        }
      });
      setDeskLabelVisible(label, scenic.id === this.hoveredScenicId);
    }
  }

  private updateAgentRingAccent(runtime: AgentRuntime): void {
    const accent = accentForCode(runtime.config.code);
    const visual = resolveAgentVisualStatus(runtime.config.status);
    setFocusRingAccent(runtime.focusRing, blendHex(accent, STATUS_TINT[visual]));
  }

  private syncAgentLeds(runtime: AgentRuntime): void {
    if (runtime.state === 'WAITING_AT_CEO' || runtime.state === 'WALKING_TO_CEO') {
      setLedMode(runtime.leds, 'red');
      return;
    }
    const pending = this.nihaoLedSnapshot?.pendingAgentIds.has(runtime.config.id) ?? false;
    setLedMode(runtime.leds, ledModeForAgentStatus(runtime.config.status, pending));
  }

  private applyNihaoLeds(): void {
    const layout = buildNihaoLedLayout(
      this.nihaoLedSnapshot ?? { agents: [], pendingAgentIds: new Set() },
    );

    for (const runtime of this.rowAgents) {
      const mode = layout.rowDesks.get(runtime.id) ?? 'green';
      setLedMode(runtime.leds, mode);
    }

    for (const scenic of this.scenic) {
      if (scenic.id.startsWith('CHIEF-R')) {
        const rowId = Number(scenic.id.slice('CHIEF-R'.length));
        const mode = layout.chiefs.get(rowId) ?? 'green';
        setLedMode(scenic.leds, mode);
        continue;
      }
      const mode = layout.scenic.get(scenic.id) ?? 'green';
      setLedMode(scenic.leds, mode);
    }
  }

  private applyHomeFraming(preserveFocus = false): void {
    if (!this.camera || !this.scene) return;
    const framing = initializeRoomCamera(this.camera, this.scene, CAMERA_ROOM_PADDING);
    this.homeFraming = framing;
    this.minOrbitRadius = framing.minOrbitRadius;
    this.maxOrbitRadius = framing.maxOrbitRadius;
    applyFramingToCamera(this.camera, framing);

    if (this.controls) {
      this.controls.minDistance = framing.minOrbitRadius;
      this.controls.maxDistance = framing.maxOrbitRadius;
      this.controls.minPolarAngle = framing.minPolarAngle;
      this.controls.maxPolarAngle = framing.maxPolarAngle;
    }

    if (preserveFocus && this.focusOrbitRadius != null) {
      return;
    }

    this.focusOrbitRadius = null;
    this.desiredCameraPos = null;
    this.lookAtTarget.copy(framing.lookAt);
    this.lookAtCurrent.copy(framing.lookAt);
    this.orbitRadius = framing.orbitRadius;
    this.orbitHeight = framing.orbitHeight;
    this.yaw = framing.yaw;
    this.targetYaw = framing.yaw;
    this.camera.position.set(
      Math.sin(this.yaw) * this.orbitRadius + this.lookAtCurrent.x * 0.15,
      this.orbitHeight,
      Math.cos(this.yaw) * this.orbitRadius + this.lookAtCurrent.z * 0.15,
    );
    if (this.controls) {
      this.controls.target.copy(this.lookAtCurrent);
      this.controls.update();
    } else {
      this.camera.lookAt(this.lookAtCurrent);
    }
  }

  private onResize(): void {
    if (!this.renderer || !this.camera) return;
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.focusOrbitRadius == null) {
      this.applyHomeFraming(false);
    } else if (this.homeFraming) {
      applyFramingToCamera(this.camera, {
        ...this.homeFraming,
        fov: this.camera.fov,
      });
      const reframed = initializeRoomCamera(this.camera, this.scene!, CAMERA_ROOM_PADDING);
      this.homeFraming = reframed;
      this.minOrbitRadius = reframed.minOrbitRadius;
      this.maxOrbitRadius = reframed.maxOrbitRadius;
      applyFramingToCamera(this.camera, reframed);
      if (this.controls) {
        this.controls.minDistance = reframed.minOrbitRadius;
        this.controls.maxDistance = reframed.maxOrbitRadius;
        this.controls.minPolarAngle = reframed.minPolarAngle;
        this.controls.maxPolarAngle = reframed.maxPolarAngle;
        this.controls.update();
      }
    }
  }
}
