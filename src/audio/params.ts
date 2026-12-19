/**
 * The only place that writes AudioParam.value (lint rule): initial values before a node
 * makes sound. Everything that changes while playing goes through smooth().
 */
export const TAU = 0.05;

export function initParam(param: AudioParam, value: number): void {
  param.value = value;
}

/** Smoothed change (plan §3.2): setTargetAtTime, skipped when the target hasn't moved. */
export class Smoothed {
  private last = NaN;
  private readonly param: AudioParam;
  private readonly relEpsilon: number;
  constructor(param: AudioParam, relEpsilon = 1e-3) {
    this.param = param;
    this.relEpsilon = relEpsilon;
  }
  set(ctx: BaseAudioContext, value: number, tau = TAU): void {
    if (Math.abs(value - this.last) <= Math.abs(this.last) * this.relEpsilon) return;
    this.last = value;
    this.param.setTargetAtTime(value, ctx.currentTime, tau);
  }
  /** Record a target scheduled elsewhere, so the next set() compares against it. */
  forget(value: number): void {
    this.last = value;
  }
  /** Immediate value for a node that isn't audible yet. */
  init(value: number): void {
    this.last = value;
    initParam(this.param, value);
  }
}
