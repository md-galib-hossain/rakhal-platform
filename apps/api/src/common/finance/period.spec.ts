import { changePct } from './period';

describe('changePct', () => {
  it('is measured against the size of the previous figure', () => {
    expect(changePct(150, 100)).toBe(50);
    expect(changePct(50, 100)).toBe(-50);
  });

  it('reads a smaller loss or a turn to profit as up when previous is negative', () => {
    expect(changePct(50, -100)).toBe(150);
    expect(changePct(-50, -100)).toBe(50);
  });

  it('reads a bigger loss as down when previous is negative', () => {
    expect(changePct(-200, -100)).toBe(-100);
  });

  it('has no figure when previous is zero', () => {
    expect(changePct(10, 0)).toBeNull();
  });
});
