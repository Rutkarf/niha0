import {
  CHIEF_OF_STAFF_COUNCIL_SPOT,
  TOWN_HALL_TABLE,
  chiefOfStaffLine,
  circleHitsBox,
  directorTalkLine,
  dispatchTaskForRow,
  isDoubleTap,
  nearestPoint,
  townHallSeatForRow,
  workerTalkLine,
} from './village-behaviour';

describe('village-behaviour (logique pure du canvas village)', () => {
  it('nearestPoint returns closest point within radius, null beyond', () => {
    const points = [
      { x: 0, z: 0, id: 'a' },
      { x: 5, z: 0, id: 'b' },
      { x: 0, z: 4, id: 'c' },
    ];
    expect(nearestPoint(points, 0.5, 0.5, 3)?.id).toBe('a');
    expect(nearestPoint(points, 4.6, 0, 3)?.id).toBe('b');
    expect(nearestPoint(points, 20, 20, 3)).toBeNull();
    expect(nearestPoint([], 0, 0, 3)).toBeNull();
  });

  it('isDoubleTap respects the time window', () => {
    expect(isDoubleTap(1000, 1300)).toBe(true);
    expect(isDoubleTap(1000, 1449)).toBe(true);
    expect(isDoubleTap(1000, 1451)).toBe(false);
    expect(isDoubleTap(0, 100)).toBe(false);
    expect(isDoubleTap(1000, 900)).toBe(false);
  });

  it('circleHitsBox expands boxes by the radius', () => {
    const box = { minX: 0, maxX: 2, minZ: 0, maxZ: 2 };
    expect(circleHitsBox(1, 1, 0.35, box)).toBe(true);
    expect(circleHitsBox(-0.3, 1, 0.35, box)).toBe(true);
    expect(circleHitsBox(-0.36, 1, 0.35, box)).toBe(false);
    expect(circleHitsBox(1, 2.4, 0.35, box)).toBe(false);
  });

  it('town hall seats: 10 directors, 5 per side, facing the table', () => {
    const seats = Array.from({ length: 10 }, (_, i) => townHallSeatForRow(i + 1));
    expect(new Set(seats.map((s) => `${s.x},${s.z}`)).size).toBe(10);
    for (const s of seats.slice(0, 5)) {
      expect(s.x).toBeLessThan(TOWN_HALL_TABLE.x);
      expect(s.rotY).toBeCloseTo(Math.PI / 2);
    }
    for (const s of seats.slice(5)) {
      expect(s.x).toBeGreaterThan(TOWN_HALL_TABLE.x);
      expect(s.rotY).toBeCloseTo(-Math.PI / 2);
    }
    expect(CHIEF_OF_STAFF_COUNCIL_SPOT.z).toBeGreaterThan(TOWN_HALL_TABLE.length / 2 - 1);
  });

  it('dispatch tasks rotate and every third requires CEO approval', () => {
    const labels = [0, 1, 2, 3].map((c) => dispatchTaskForRow('Support', c).label);
    expect(labels[0]).toContain('Support');
    expect(new Set(labels).size).toBeGreaterThan(1);
    expect(dispatchTaskForRow('Support', 2).requiresApproval).toBe(true);
    expect(dispatchTaskForRow('Support', 5).requiresApproval).toBe(true);
    expect(dispatchTaskForRow('Support', 0).requiresApproval).toBe(false);
    expect(dispatchTaskForRow('Support', 1, '  Tâche libre  ').label).toBe('Tâche libre');
  });

  it('talk lines are contextual and non-empty', () => {
    expect(directorTalkLine('Finance', 'Directeur Financier')).toContain('Finance');
    expect(workerTalkLine('Comptable général', 'R5A1-Comptable général')).toContain('Comptable');
    expect(chiefOfStaffLine(2, null)).toContain('2 validation');
    expect(chiefOfStaffLine(0, 'RH')).toContain('RH');
    expect(chiefOfStaffLine(0, null)).toContain('calme');
  });
});
