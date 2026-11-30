import React, { useCallback, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  Check,
  HeartPulse,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  UserCheck,
  X,
} from 'lucide-react';
import PoseAnalyzer from './components/PoseAnalyzer';
import ConsultationRoom from './components/ConsultationRoom';
import {
  EXTERNAL_CLIENT_ID_REGEX,
  appendCommandLog,
  sanitizeExternalClientId,
  setStage,
  setUserId,
  startConsultationSession,
} from './store';

export default function App() {
  const dispatch = useDispatch();
  const {
    stage,
    userId,
    conditionKey,
    measuredMetrics,
    sessionNumber,
    isFollowUpSession,
    commandLog,
  } = useSelector((state) => state.session);

  const [demoFallback, setDemoFallback] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [sessionMountKey, setSessionMountKey] = useState(1);
  const [showJudgeDrawer, setShowJudgeDrawer] = useState(false);

  const isClientIdValid = EXTERNAL_CLIENT_ID_REGEX.test(userId);

  /**
   * Async token-fetcher function passed as the first argument to
   * `NapsterCompanionApiSdk.init(getToken, options)` inside ConsultationRoom.jsx.
   * Ensures the single-use Napster WebRTC token is minted after the browser
   * microphone permission prompt is accepted.
   */
  const mintSessionToken = useCallback(
    async (isFollowUp = false) => {
      const safeClientId = EXTERNAL_CLIENT_ID_REGEX.test(userId)
        ? userId
        : sanitizeExternalClientId(userId);

      if (safeClientId !== userId) {
        dispatch(setUserId(safeClientId));
      }

      const response = await fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: safeClientId,
          conditionKey,
          measuredMetrics,
          isFollowUpSession: isFollowUp,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      setDemoFallback(Boolean(data.demoFallback || !data.token));

      dispatch(
        startConsultationSession({
          condition: data.condition,
          conditionKey: data.conditionKey || conditionKey,
          connectionPayload: data.connectionPayload,
          isFollowUp,
        })
      );

      dispatch(
        appendCommandLog({
          type: 'POST /api/connections',
          payload: data.connectionPayload,
          summary: isFollowUp
            ? `Token-fetcher minted follow-up WebRTC token for externalClientId="${safeClientId}"`
            : `Token-fetcher minted single-use WebRTC token with externalClientProfile (${conditionKey})`,
        })
      );

      return data.token || null;
    },
    [userId, conditionKey, measuredMetrics, dispatch]
  );

  const handleStartConsultation = async (isFollowUp = false) => {
    const safeClientId = EXTERNAL_CLIENT_ID_REGEX.test(userId)
      ? userId
      : sanitizeExternalClientId(userId);
    if (safeClientId !== userId) {
      dispatch(setUserId(safeClientId));
    }

    setIsConnecting(true);
    try {
      dispatch(
        startConsultationSession({
          condition: null,
          conditionKey,
          connectionPayload: null,
          isFollowUp,
        })
      );
      setSessionMountKey((prev) => prev + 1);
    } finally {
      setIsConnecting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F6F2] text-slate-900">
      {/* Clean Clinical Studio Header */}
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-900">
                  Maya Mobility Studio
                </span>
                <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700 ring-1 ring-teal-600/15">
                  Preventive Care
                </span>
              </div>
              <p className="text-xs text-slate-500">
                3D Pose Biomechanics &amp; Live Guided Movement Coaching
              </p>
            </div>
          </div>

          {/* Center 2-Step Patient Journey Indicator */}
          <nav className="hidden items-center gap-2 rounded-full border border-stone-200 bg-stone-100/70 p-1 md:flex">
            <button
              type="button"
              onClick={() => dispatch(setStage('pose_analysis'))}
              className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                stage === 'pose_analysis'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                  stage === 'pose_analysis'
                    ? 'bg-teal-600 text-white'
                    : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                {stage === 'consultation' ? <Check className="h-3 w-3" /> : '1'}
              </span>
              Movement Assessment
            </button>

            <button
              type="button"
              onClick={() => {
                if (stage !== 'consultation') {
                  handleStartConsultation(false);
                }
              }}
              className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                stage === 'consultation'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                  stage === 'consultation'
                    ? 'bg-teal-600 text-white'
                    : 'bg-stone-200 text-slate-600'
                }`}
              >
                2
              </span>
              Live Session with Maya
            </button>
          </nav>

          {/* Right Compliance Pill + Collapsible Judge Telemetry Drawer Toggle */}
          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/80 px-3 py-1 text-xs font-medium text-amber-800 lg:flex">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
              <span>AI Mobility Guide — Not a Medical Diagnosis</span>
            </div>

            <button
              type="button"
              onClick={() => setShowJudgeDrawer((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                showJudgeDrawer
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-stone-200 bg-white text-slate-700 shadow-sm hover:bg-stone-50'
              }`}
              title="Open Judge & Developer Telemetry (externalClientId & live WebRTC sendCommand log)"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Judge Inspector</span>
              {commandLog.length > 0 && (
                <span className="rounded-full bg-teal-600 px-1.5 py-0.2 font-mono text-[10px] text-white">
                  {commandLog.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Judge & Developer Telemetry Bar */}
        {showJudgeDrawer && (
          <div className="border-t border-slate-800 bg-slate-900 px-6 py-4 text-slate-100 shadow-inner">
            <div className="mx-auto max-w-7xl">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-teal-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-teal-400">
                    Napster API Judge &amp; Developer Telemetry Inspector
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {/* Persistent externalClientId Input */}
                  <div
                    className={`flex items-center gap-2 rounded-lg border bg-slate-950 px-3 py-1.5 text-xs ${
                      isClientIdValid ? 'border-slate-700' : 'border-rose-500'
                    }`}
                  >
                    <UserCheck className="h-3.5 w-3.5 text-teal-400" />
                    <span className="text-slate-400">externalClientId:</span>
                    <input
                      type="text"
                      maxLength={32}
                      value={userId}
                      onChange={(e) => dispatch(setUserId(e.target.value))}
                      onBlur={() => {
                        if (!EXTERNAL_CLIENT_ID_REGEX.test(userId)) {
                          dispatch(setUserId(sanitizeExternalClientId(userId)));
                        }
                      }}
                      className="w-44 bg-transparent font-mono text-xs font-semibold text-teal-300 focus:outline-none"
                    />
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                      {userId.length}/32 • Session #{sessionNumber}
                      {isFollowUpSession ? ' (Memory Recall)' : ''}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowJudgeDrawer(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Live sendCommand & WebRTC DataChannel Event Stream */}
              <div className="mt-3 max-h-36 space-y-1.5 overflow-y-auto font-mono text-[11px]">
                {commandLog.length === 0 ? (
                  <p className="text-slate-400">
                    No WebRTC DataChannel events yet. Start a consultation or launch an exercise
                    video to inspect <code className="text-teal-300">onData</code> and{' '}
                    <code className="text-teal-300">instance.sendCommand</code> payloads.
                  </p>
                ) : (
                  commandLog.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/80 px-3 py-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-teal-500/15 px-1.5 py-0.5 font-bold text-teal-300">
                          {entry.type}
                        </span>
                        <span className="text-slate-200">{entry.summary}</span>
                      </div>
                      <span className="text-[10px] text-slate-500">{entry.time}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Studio Content */}
      <main className="mx-auto max-w-7xl px-6 py-8">
        {stage === 'pose_analysis' ? (
          <PoseAnalyzer
            onStartConsultation={handleStartConsultation}
            isConnecting={isConnecting}
          />
        ) : (
          <ConsultationRoom
            key={sessionMountKey}
            getToken={mintSessionToken}
            demoFallback={demoFallback}
            onBackToAnalyzer={() => dispatch(setStage('pose_analysis'))}
            onStartFollowUpSession={() => handleStartConsultation(true)}
            isReconnecting={isConnecting}
          />
        )}
      </main>
    </div>
  );
}
