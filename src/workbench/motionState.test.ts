import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRadialThumbRotationDelta,
  computeTabDirection,
  diffWorkbenchMotion,
  type WorkbenchMotionSnapshot,
} from './motionState';

const BASE_SNAPSHOT: WorkbenchMotionSnapshot = {
  filter: 'all',
  selectedSessionId: 'sess-codex-1',
  isInspecting: false,
  inspectedStepIdx: 2,
  latestNarrationSignature: '21:10:02|完成登录鉴权改造',
  topTrafficId: 'pkt-101',
  engineHeadlines: {
    codex: '完成登录鉴权改造',
    claude: '修复并发缓存竞争',
    antigravity: '等待数据库迁移审批',
  },
};

test('computeTabDirection resolves forward, backward, and stationary tab transitions', () => {
  const navOrder = ['workbench', 'relay', 'daemon', 'deploy'] as const;
  assert.equal(computeTabDirection(navOrder, null, 'workbench'), 'none');
  assert.equal(computeTabDirection(navOrder, 'workbench', 'workbench'), 'none');
  assert.equal(computeTabDirection(navOrder, 'workbench', 'relay'), 'forward');
  assert.equal(computeTabDirection(navOrder, 'workbench', 'deploy'), 'forward');
  assert.equal(computeTabDirection(navOrder, 'deploy', 'daemon'), 'backward');
  assert.equal(computeTabDirection(navOrder, 'relay', 'workbench'), 'backward');
});

test('diffWorkbenchMotion isolates background narration pushes from structural pane transitions', () => {
  // Initial mount has no spurious entrance animations on sub-items
  const initialPlan = diffWorkbenchMotion(null, BASE_SNAPSHOT);
  assert.equal(initialPlan.sessionListMotion, 'none');
  assert.equal(initialPlan.detailPaneMotion, 'none');
  assert.equal(initialPlan.freshTimelineSignature, null);
  assert.equal(initialPlan.freshTrafficId, null);
  assert.deepEqual(initialPlan.updatedEngines, []);

  // Live Chinese narration arrival for the active session animates only the new message, engine cell, and BLE packet row
  const afterPush: WorkbenchMotionSnapshot = {
    ...BASE_SNAPSHOT,
    latestNarrationSignature: '21:10:09|单测 47 项全部通过',
    topTrafficId: 'pkt-102',
    engineHeadlines: {
      ...BASE_SNAPSHOT.engineHeadlines,
      codex: '单测 47 项全部通过',
    },
  };
  const pushPlan = diffWorkbenchMotion(BASE_SNAPSHOT, afterPush);
  assert.equal(pushPlan.sessionListMotion, 'none');
  assert.equal(pushPlan.detailPaneMotion, 'none');
  assert.equal(pushPlan.freshTimelineSignature, '21:10:09|单测 47 项全部通过');
  assert.equal(pushPlan.freshTrafficId, 'pkt-102');
  assert.deepEqual(pushPlan.updatedEngines, ['codex']);

  // Switching sessions triggers detail cross-slide without falsely marking existing timeline item as fresh push
  const switchedSession: WorkbenchMotionSnapshot = {
    ...afterPush,
    selectedSessionId: 'sess-claude-2',
    latestNarrationSignature: '21:08:40|修复并发缓存竞争',
  };
  const switchPlan = diffWorkbenchMotion(afterPush, switchedSession);
  assert.equal(switchPlan.detailPaneMotion, 'session-switch');
  assert.equal(switchPlan.freshTimelineSignature, null);

  // Opening and closing workflow inspector triggers directional drill-in and drill-out
  const openedInspector: WorkbenchMotionSnapshot = {
    ...switchedSession,
    isInspecting: true,
    inspectedStepIdx: 1,
  };
  assert.equal(
    diffWorkbenchMotion(switchedSession, openedInspector).detailPaneMotion,
    'inspector-drill-in'
  );

  const steppedInspector: WorkbenchMotionSnapshot = {
    ...openedInspector,
    inspectedStepIdx: 2,
  };
  assert.equal(
    diffWorkbenchMotion(openedInspector, steppedInspector).detailPaneMotion,
    'step-focus-shift'
  );

  const closedInspector: WorkbenchMotionSnapshot = {
    ...steppedInspector,
    isInspecting: false,
  };
  assert.equal(
    diffWorkbenchMotion(steppedInspector, closedInspector).detailPaneMotion,
    'inspector-drill-out'
  );

  // Changing engine filter animates only session list
  const filtered: WorkbenchMotionSnapshot = {
    ...closedInspector,
    filter: 'claude',
  };
  assert.equal(diffWorkbenchMotion(closedInspector, filtered).sessionListMotion, 'filter-glide');
});

test('computeRadialThumbRotationDelta calculates smooth compositor rotation for 3-oclock bezel arc', () => {
  const first = computeRadialThumbRotationDelta(null, -24, -12);
  assert.equal(first.nextMidDeg, -18);
  assert.equal(first.fromRotateDeg, 0);

  const scrolledDown = computeRadialThumbRotationDelta(first.nextMidDeg, -6, 6);
  assert.equal(scrolledDown.nextMidDeg, 0);
  assert.equal(scrolledDown.fromRotateDeg, -18);

  const scrolledUp = computeRadialThumbRotationDelta(scrolledDown.nextMidDeg, -18, -6);
  assert.equal(scrolledUp.nextMidDeg, -12);
  assert.equal(scrolledUp.fromRotateDeg, 12);

  const unchanged = computeRadialThumbRotationDelta(-12, -18.1, -5.9);
  assert.equal(unchanged.fromRotateDeg, 0);
});

test('hapticProfile maps tick, swipe, boundary, confirm, reject, and alert to distinct LRA envelopes and shockwaves', async () => {
  const {
    computeCircularSwipeFollow,
    computeSwipeTransitionDuration,
    resolveHapticVisualSpec,
  } = await import('./hapticProfile');

  const tick = resolveHapticVisualSpec({ kind: 'tick', dotIndex: 2, totalDots: 9, durationMs: 18 });
  assert.equal(tick.casingClass, 'zos-haptic-tick');
  assert.equal(tick.haloClass, 'halo-pulse-tick');
  assert.ok(tick.label.includes('3/9'));

  const swipeLeft = resolveHapticVisualSpec({ kind: 'swipe', direction: 'left', durationMs: 24 });
  assert.equal(swipeLeft.casingClass, 'zos-haptic-swipe-left');
  assert.equal(swipeLeft.haloClass, 'halo-pulse-swipe');
  assert.ok(swipeLeft.label.includes('左滑切页'));

  const confirm = resolveHapticVisualSpec({ kind: 'confirm' });
  const reject = resolveHapticVisualSpec({ kind: 'reject' });
  const alertSpec = resolveHapticVisualSpec({ kind: 'alert' });
  assert.equal(confirm.haloClass, 'halo-pulse-confirm');
  assert.equal(reject.haloClass, 'halo-pulse-reject');
  assert.equal(alertSpec.casingClass, 'zos-vibrating');
  assert.equal(alertSpec.autoClearMs, 0);
  assert.equal(confirm.barScales.length, 7);

  // Circular swipe-follow curves along a wrist arc and supports stage-level right-swipe pop-back & left-swipe drill-down
  const stageBack = computeCircularSwipeFollow(28, 0, {
    hasScrollPlane: false,
    canPopBack: true,
  });
  assert.equal(stageBack.target, 'page-stage');
  assert.equal(stageBack.rimSide, 'left');
  assert.equal(stageBack.armed, true);
  assert.equal(stageBack.showBackChevron, true);
  assert.ok(stageBack.translateY > 0);
  assert.ok(stageBack.scale < 1);

  const stageForward = computeCircularSwipeFollow(-34, 0, {
    hasScrollPlane: false,
    canPopBack: true,
  });
  assert.equal(stageForward.target, 'page-stage');
  assert.equal(stageForward.rimSide, 'right');
  assert.equal(stageForward.armed, true);
  assert.equal(stageForward.showBackChevron, false);
  assert.ok(stageForward.rotateDeg < 0);

  const carouselLeft = computeCircularSwipeFollow(-18, 0, {
    hasScrollPlane: true,
    canPopBack: false,
  });
  assert.equal(carouselLeft.target, 'scroll-plane');
  assert.equal(carouselLeft.rimSide, 'right');
  assert.equal(carouselLeft.armed, false);
  assert.ok(carouselLeft.rotateDeg < 0);

  // Fast flick shortens transition duration smoothly without dropping below 132ms
  assert.equal(computeSwipeTransitionDuration(0, 190), 190);
  assert.ok(computeSwipeTransitionDuration(0.9, 190) < 170);
  assert.equal(computeSwipeTransitionDuration(5, 190), 132);
});

test('velocity-aware dragPhysics arms horizontal commit once with hysteresis and commits fast short wrist flicks', async () => {
  const {
    beginDrag,
    createDragTracker,
    finishDrag,
    getLastReleaseVelocity,
    updateDrag,
  } = await import('../zos/dragPhysics');

  const tracker = createDragTracker();

  // 1. Crossing 40px horizontal drag arms once and re-arms only after dropping below hysteresis (< 26px)
  beginDrag(tracker, 1, 240, 240, 1000);
  const m1 = updateDrag(tracker, 215, 240, 1020); // -25px
  assert.equal(m1.armedJustNow, false);
  const m2 = updateDrag(tracker, 196, 240, 1040); // -44px -> crosses 40px!
  assert.equal(m2.armedJustNow, true);
  const m3 = updateDrag(tracker, 188, 240, 1060); // -52px -> already armed, does not double-fire
  assert.equal(m3.armedJustNow, false);
  const m4 = updateDrag(tracker, 220, 240, 1080); // -20px -> drops below 26px hysteresis, disarms
  assert.equal(m4.armedJustNow, false);
  const m5 = updateDrag(tracker, 195, 240, 1100); // -45px -> re-arms!
  assert.equal(m5.armedJustNow, true);
  const end1 = finishDrag(tracker, 195, 240, 1110);
  assert.deepEqual(end1, { wasDrag: true, finalGesture: 'left' });

  // 2. Fast short horizontal flick (-24px in 30ms => 0.8 px/ms) commits 'left' even below 40px static threshold
  beginDrag(tracker, 2, 260, 240, 2000);
  updateDrag(tracker, 248, 240, 2015);
  updateDrag(tracker, 236, 240, 2030);
  const fastFlickEnd = finishDrag(tracker, 236, 240, 2034);
  assert.deepEqual(fastFlickEnd, { wasDrag: true, finalGesture: 'left' });
  assert.ok(getLastReleaseVelocity(tracker) >= 0.45);

  // 3. Slow short horizontal drag (-24px over 320ms) rubber-bands back without committing
  beginDrag(tracker, 3, 260, 240, 3000);
  updateDrag(tracker, 248, 240, 3160);
  updateDrag(tracker, 236, 240, 3320);
  const slowDragEnd = finishDrag(tracker, 236, 240, 3350);
  assert.deepEqual(slowDragEnd, { wasDrag: true, finalGesture: null });
});

test('watchMonitorBridge maps live bridge sessions into v3.0.10 directory & commentary snapshots', async () => {
  const {
    createStudioWatchMonitor,
    isReactiveMonitorRoute,
    mapBridgeSessionToMonitorSession,
  } = await import('./watchMonitorBridge');

  assert.equal(isReactiveMonitorRoute('page/monitor-home'), true);
  assert.equal(isReactiveMonitorRoute('/page/session.js'), true);
  assert.equal(isReactiveMonitorRoute('page/approval'), false);

  const mapped = mapBridgeSessionToMonitorSession(
    {
      id: 'ag_test_1',
      engine: 'antigravity',
      workspace: '~/work/antigravity-ui',
      title: '重构圆屏目录排版',
      status: 'running',
      phase: '实时播报中',
      updatedAt: 1730000100000,
      narrations: [
        { time: '14:20:10', text: '已完成目录按钮与字号调整，正在运行单元测试。' },
      ],
      changedFiles: [{ path: 'page/monitor-home.js', add: 24, del: 8 }],
      diffAdd: 24,
      diffDel: 8,
    },
    1730000100000
  );

  assert.equal(mapped.open, true);
  assert.equal(mapped.state, 'running');
  assert.equal(mapped.project, '~/work/antigravity-ui');
  assert.equal(mapped.commentary.length, 1);
  assert.ok(mapped.narrations.length >= 2);

  const monitor = createStudioWatchMonitor();
  const initial = monitor.getSnapshot();
  assert.equal(initial.connection, 'connected');
  assert.equal(initial.workerOnline, true);
  const openProjects = new Set(initial.sessions.filter((s) => s.open).map((s) => s.project));
  assert.ok(openProjects.size >= 4);
  assert.ok(initial.sessions.some((s) => !s.open));
  monitor.close();
});

test('watchViewportGeometry enforces authentic T-Rex 3 bezel-to-480x480 ratio, unclipped screws, multi-res aperture, and circular chord safety', async () => {
  const {
    TREX3_VIEWPORT_SPEC,
    computeContentBandClipWindow,
    computeRegularOctagonPoints,
    computeWatchStageScale,
    resolveWatchScreenAperture,
  } = await import('./watchViewportGeometry');
  const { isRoundedRectInsideCircle } = await import('../../utils/circleMath.js');

  // 1. Hardware bezel-to-display ratio matches real Amazfit T-Rex 3 (48.5mm / 38.1mm = 1.273) within < 0.25%
  const realRatio = TREX3_VIEWPORT_SPEC.physicalCaseMm / TREX3_VIEWPORT_SPEC.physicalDisplayMm;
  const pixelRatio = TREX3_VIEWPORT_SPEC.casingSizePx / TREX3_VIEWPORT_SPEC.logicalScreenPx;
  assert.ok(Math.abs(pixelRatio - realRatio) < 0.004);

  // 2. Regular octagon has equal cardinal and 45-degree diagonal perpendicular distance from center
  const c = TREX3_VIEWPORT_SPEC.casingCenterPx;
  const apothem = TREX3_VIEWPORT_SPEC.octagonOuterApothemPx;
  const pts = computeRegularOctagonPoints(c, apothem);
  assert.equal(pts.length, 8);
  const topDist = c - pts[0][1];
  // Diagonal segment pts[1] -> pts[2] has slope +1: x - y - (x1 - y1) = 0
  const diagDist = Math.abs(c - c - (pts[1][0] - pts[1][1])) / Math.SQRT2;
  assert.ok(Math.abs(topDist - apothem) < 0.05);
  assert.ok(Math.abs(diagDist - apothem) < 0.05);

  // 3. Corner screws sit strictly inside the titanium bezel wall (never clipped by inner chamfer r=264 or outer facet R=289)
  const screwInnerEdge = TREX3_VIEWPORT_SPEC.screwOrbitRadiusPx - TREX3_VIEWPORT_SPEC.screwOuterRadiusPx;
  const screwOuterEdge = TREX3_VIEWPORT_SPEC.screwOrbitRadiusPx + TREX3_VIEWPORT_SPEC.screwOuterRadiusPx;
  assert.ok(screwInnerEdge > TREX3_VIEWPORT_SPEC.innerChamferOuterRadiusPx + 4);
  assert.ok(screwOuterEdge < TREX3_VIEWPORT_SPEC.octagonInnerApothemPx - 4);

  // 4. 480x480 vs 466x466 circular aperture closes gap seamlessly
  const ap480 = resolveWatchScreenAperture(480);
  assert.equal(ap480.scale, 1);
  assert.equal(ap480.activeRadiusPx, 240);
  assert.equal(ap480.glassDeadbandStrokeWidthPx, 16);

  const ap466 = resolveWatchScreenAperture(466);
  assert.ok(Math.abs(ap466.scale - 466 / 480) < 0.00001);
  assert.equal(ap466.activeRadiusPx, 233);
  assert.equal(ap466.glassDeadbandStrokeWidthPx, 23);

  // 5. Responsive stage scaling never overflows container width across desktop, split-screen, and mobile
  for (const containerWidth of [506, 442, 324]) {
    const fit = computeWatchStageScale(containerWidth);
    assert.ok(
      TREX3_VIEWPORT_SPEC.assemblyPhysicalWidthPx * fit.scale <= containerWidth,
      `Physical width overflowed ${containerWidth}px at scale ${fit.scale}`
    );
    assert.ok(
      TREX3_VIEWPORT_SPEC.assemblyPhysicalHeightPx * fit.scale <= fit.stageHeightPx,
      `Physical height overflowed ${fit.stageHeightPx}px at scale ${fit.scale}`
    );
  }

  // 6. Dynamic content-band clipping window isolates scrollable middle rows from fixed header/footer
  const homeClip = computeContentBandClipWindow(119, 343, 480);
  assert.equal(homeClip.topPx, 115);
  assert.equal(homeClip.bottomPx, 346);
  assert.equal(homeClip.bottomInsetPx, 134);

  const sessionClip = computeContentBandClipWindow(136, 340, 480);
  assert.equal(sessionClip.topPx, 132);
  assert.equal(sessionClip.bottomPx, 343);

  // 7. All v3.0.10 interactive buttons on monitor-home, monitor-project, session, and monitor-settings stay inside r <= 230
  const v3Buttons: Array<[string, number, number, number, number, number]> = [
    ['directory row 0', 77, 119, 326, 45, 17],
    ['directory row 1', 58, 194, 364, 45, 17],
    ['directory row 2', 68, 269, 344, 45, 17],
    ['directory prev', 108, 347, 96, 40, 17],
    ['directory next', 276, 347, 96, 40, 17],
    ['directory history', 117, 395, 116, 43, 17],
    ['directory settings', 247, 395, 116, 43, 17],
    ['session prev', 110, 344, 88, 38, 17],
    ['session next', 282, 344, 88, 38, 17],
    ['session updatesTab', 100, 389, 104, 41, 17],
    ['session activityTab', 208, 389, 104, 41, 17],
    ['session back', 316, 389, 64, 41, 17],
    ['settings reminder', 94, 213, 292, 49, 17],
    ['settings retry', 109, 333, 262, 45, 17],
    ['settings back', 162, 391, 156, 45, 17],
  ];
  for (const [name, x, y, w, h, r] of v3Buttons) {
    assert.equal(
      isRoundedRectInsideCircle(x, y, w, h, r, 230),
      true,
      `Expected ${name} (${x},${y},${w},${h},r=${r}) to stay strictly inside r <= 230`
    );
  }
});

test('computeSegmentedPillFlip, computeInPlaceBandTransitionSpec, parseWatchPaginationCounter, and computeTopologyHopSequence produce deterministic compositor choreography', async () => {
  const {
    computeInPlaceBandTransitionSpec,
    computeSegmentedPillFlip,
    computeTopologyHopSequence,
    parseWatchPaginationCounter,
  } = await import('./motionState');

  // 1. Center-origin FLIP math for sliding pill & underline indicators
  const noPrev = computeSegmentedPillFlip(null, { left: 120, width: 80 });
  assert.equal(noPrev.shouldAnimate, false);

  const sameSpot = computeSegmentedPillFlip(
    { left: 120, width: 80 },
    { left: 120.3, width: 80.4 }
  );
  assert.equal(sameSpot.shouldAnimate, false);

  const slideRight = computeSegmentedPillFlip(
    { left: 100, width: 60 }, // center = 130
    { left: 170, width: 100 } // center = 220
  );
  assert.equal(slideRight.shouldAnimate, true);
  assert.equal(slideRight.dxPx, -90);
  assert.equal(slideRight.scaleX, 0.6);

  // 2. Dual-layer circular content-band transitions stay strictly <= 200ms and oppose enter/exit vectors
  const rollDown = computeInPlaceBandTransitionSpec('roll-down', 0, -12, 0.8);
  assert.equal(rollDown.isHorizontal, false);
  assert.ok(rollDown.durationMs >= 132 && rollDown.durationMs <= 185);
  assert.ok(rollDown.enterY > 0 && rollDown.exitY < 0);

  const rollUp = computeInPlaceBandTransitionSpec('roll-up', 0, 10, 0.4);
  assert.ok(rollUp.enterY < 0 && rollUp.exitY > 0);

  const tabRight = computeInPlaceBandTransitionSpec('tab-right', -16, 0, 1.1);
  assert.equal(tabRight.isHorizontal, true);
  assert.equal(tabRight.moveRightToLeft, true);
  assert.ok(tabRight.enterX > 0 && tabRight.exitX < 0);
  assert.ok(tabRight.durationMs < 184);

  // 3. Watch pagination counter parser matches "1/2", "2/3" and rejects non-pagination strings
  assert.deepEqual(parseWatchPaginationCounter('1/2'), { current: 0, total: 2 });
  assert.deepEqual(parseWatchPaginationCounter(' 2 / 3 '), { current: 1, total: 3 });
  assert.equal(parseWatchPaginationCounter('1/1'), null);
  assert.equal(parseWatchPaginationCounter('3/2'), null);
  assert.equal(parseWatchPaginationCounter('+142/-38'), null);
  assert.equal(parseWatchPaginationCounter('4 个目录'), null);

  // 4. 4-hop sequential node delays reverse cleanly between inbound and outbound BLE packets
  assert.deepEqual(computeTopologyHopSequence('inbound', 4, 80), [0, 80, 160, 240]);
  assert.deepEqual(computeTopologyHopSequence('outbound', 4, 80), [240, 160, 80, 0]);
});

test('sampleDampedSpring, computeVerticalPlatterFlip, and computeStudioWatchTilt deliver Apple fluid spring & studio parallax physics', async () => {
  const {
    computeStudioWatchTilt,
    computeVerticalPlatterFlip,
    sampleDampedSpring,
  } = await import('./motionState');

  // 1. Apple damped spring satisfies exact boundary conditions, fast initial acceleration, and subtle fluid cushion
  assert.equal(sampleDampedSpring(0), 0);
  assert.equal(sampleDampedSpring(1), 1);
  assert.ok(sampleDampedSpring(0.35) > 0.68, 'Expected rapid initial response like UIKit spring');
  const peak = Math.max(
    sampleDampedSpring(0.65, { dampingRatio: 0.82, naturalFreq: 7.6 }),
    sampleDampedSpring(0.75, { dampingRatio: 0.82, naturalFreq: 7.6 }),
    sampleDampedSpring(0.85, { dampingRatio: 0.82, naturalFreq: 7.6 })
  );
  assert.ok(peak > 1 && peak < 1.04, `Expected subtle Apple spring cushion (1..1.04), got ${peak}`);

  // 2. Vertical platter FLIP glides list selection highlights cleanly without triggering on < 1.5px micro-jitter
  assert.equal(computeVerticalPlatterFlip(null, { top: 200, height: 84 }).shouldAnimate, false);
  assert.equal(
    computeVerticalPlatterFlip({ top: 200, height: 84 }, { top: 200.6, height: 84.2 }).shouldAnimate,
    false
  );
  const vGlide = computeVerticalPlatterFlip({ top: 180, height: 80 }, { top: 270, height: 100 });
  assert.equal(vGlide.shouldAnimate, true);
  assert.equal(vGlide.dyPx, -100); // prevCenter 220 - nextCenter 320
  assert.equal(vGlide.scaleY, 0.8);

  // 3. Watch Studio sapphire tilt clamps perspective strictly <= maxDeg and shifts specular sheen inversely
  const neutralTilt = computeStudioWatchTilt(0, 0, 1.6);
  assert.equal(neutralTilt.rotateXDeg, 0);
  assert.equal(neutralTilt.rotateYDeg, 0);
  assert.equal(neutralTilt.sheenXPercent, 34);
  assert.equal(neutralTilt.sheenYPercent, 26);

  const cornerTilt = computeStudioWatchTilt(2.5, -2.5, 1.6);
  assert.equal(cornerTilt.rotateYDeg, 1.6);
  assert.equal(cornerTilt.rotateXDeg, 1.6);
  assert.ok(cornerTilt.sheenXPercent < 34);
  assert.ok(cornerTilt.sheenYPercent > 26);
});
