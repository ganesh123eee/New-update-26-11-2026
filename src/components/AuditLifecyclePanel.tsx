import React, { useState } from 'react';
import {
  ArrowRightCircle,
  BellRing,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileText,
  History,
  Loader2,
  Mail,
  PenTool,
  PlayCircle,
  ShieldCheck,
  UserCheck,
  Users
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';
import {
  cn,
  formatAuditTimestamp,
  formatDateTime,
  formatIsoDateOnly,
  normalizeSyMetricText
} from '../lib/utils';
import {
  EnrichedAuditLog,
  formatActorInline,
  formatConciseHandoff,
  formatDetailEntries,
  LifecycleReportSummary,
  LifecycleStage,
  LifecycleTimelineEvent,
  sanitizeAuditChanges,
  sanitizeAuditDisplayText
} from '../utils/auditLifecycle';
import { generateFinalAuditReportPdf, generateSingleActivityAuditReportPdf } from '../utils/finalAuditReportPdf';
import { sanitizeReportBrandName } from '../utils/pdfBranding';

interface AuditLifecyclePanelProps {
  summary: LifecycleReportSummary;
  compact?: boolean;
  onExportCsv?: () => void;
  title?: string;
}

const getStageBadgeClass = (stage: LifecycleStage) => {
  switch (stage) {
    case 'Initiation':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'In Progress':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Review / Signature':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Closing':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Post-Closure':
      return 'bg-purple-50 text-purple-700 border-purple-200';
    default:
      return 'bg-slate-50 text-slate-700 border-slate-200';
  }
};

const getStageDotClass = (stage: LifecycleStage) => {
  switch (stage) {
    case 'Initiation':
      return 'bg-blue-600 text-white';
    case 'In Progress':
      return 'bg-indigo-600 text-white';
    case 'Review / Signature':
      return 'bg-amber-500 text-white';
    case 'Closing':
      return 'bg-emerald-600 text-white';
    case 'Post-Closure':
      return 'bg-purple-600 text-white';
    default:
      return 'bg-slate-600 text-white';
  }
};

const StageIcon = ({ stage }: { stage: LifecycleStage }) => {
  switch (stage) {
    case 'Initiation':
      return <PlayCircle className="w-3.5 h-3.5" />;
    case 'In Progress':
      return <Clock className="w-3.5 h-3.5" />;
    case 'Review / Signature':
      return <FileCheck2 className="w-3.5 h-3.5" />;
    case 'Closing':
      return <CheckCircle2 className="w-3.5 h-3.5" />;
    case 'Post-Closure':
      return <ShieldCheck className="w-3.5 h-3.5" />;
    default:
      return <History className="w-3.5 h-3.5" />;
  }
};

export function exportLifecycleCsv(summary: LifecycleReportSummary, filenamePrefix: string) {
  const headers = [
    'Step #',
    'Stage',
    'Timestamp',
    'When (Timing / Context)',
    'Action',
    'View Details / Purpose',
    'Who Initiated',
    'Performed By (Name)',
    'Performed By Employee ID',
    'Performed By Email ID',
    'Performed By Role',
    'All Involved in Activity',
    'To Whom Triggered / Notified',
    'Completion / Again Trigger 2nd Party',
    'Summary',
    'Field Changes',
    'View Details (Metadata)'
  ];

  const rows = summary.events.map((ev, idx) => {
    const safeChanges = sanitizeAuditChanges(ev.changes) || [];
    return [
      String(idx + 1).padStart(2, '0'),
      ev.stage,
      ev.timestamp ? formatAuditTimestamp(ev.timestamp) : '-',
      ev.when || '-',
      normalizeSyMetricText(sanitizeAuditDisplayText(ev.action)),
      normalizeSyMetricText(sanitizeAuditDisplayText(ev.why || '-')),
      normalizeSyMetricText(ev.initiatedBy ? formatActorInline(ev.initiatedBy) : formatActorInline(summary.initiatedBy)),
      normalizeSyMetricText(ev.actor.name),
      ev.actor.employeeId || '—',
      ev.actor.email || '—',
      ev.actor.role || '-',
      ev.involvedParties
        .map((p) => `${sanitizeAuditDisplayText(p.roleInActivity)}: ${p.name}${p.employeeId ? ` [${p.employeeId}]` : ''}${p.email ? ` (${p.email})` : ''}`)
        .join(' | '),
      ev.notifiedOnFinish.map((n) => sanitizeAuditDisplayText(n)).join(' | ') || '-',
      sanitizeAuditDisplayText(ev.nextAfterFinish || '-'),
      normalizeSyMetricText(sanitizeAuditDisplayText(ev.summary)),
      safeChanges.map((c) => `${sanitizeAuditDisplayText(c.field)}: ${c.from ?? '-'} -> ${c.to ?? '-'}`).join('; '),
      formatDetailEntries(ev.details)
        .map((d) => `${d.label}: ${d.value}`)
        .join(' | ')
    ];
  });

  const csv = [headers, ...rows]
    .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}_${summary.entityId}_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const SingleActivityDetailCard: React.FC<{ log: EnrichedAuditLog }> = ({ log }) => {
  const { branding } = useAuth();
  const [exportingSinglePdf, setExportingSinglePdf] = useState(false);
  const detailPairs = formatDetailEntries(log.details);
  const safeChanges = sanitizeAuditChanges(log.changes);

  const handleDownloadActivityPdf = async () => {
    setExportingSinglePdf(true);
    try {
      await generateSingleActivityAuditReportPdf(log, branding);
      toast.success('Final Audit Report PDF downloaded');
    } catch (err) {
      console.error('Failed to download activity Final Audit Report PDF:', err);
      toast.error('Failed to download Final Audit Report PDF');
    } finally {
      setExportingSinglePdf(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('px-2 py-0.5 rounded-full border text-[11px] font-medium', getStageBadgeClass(log.stage))}>
              {log.stage}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-[11px] font-medium capitalize">
              {log.resolvedEntityType.replace(/_/g, ' ')}
            </span>
            <h4 className="text-base font-semibold text-slate-900">{log.action}</h4>
          </div>
          <p className="text-xs text-slate-500">
            Module: <span className="font-semibold text-slate-800">{log.module}</span>
            {log.entityTitle ? ` • ${log.entityTitle}` : ''}
            {log.entityId ? ` • ID: ${log.entityId}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-xs font-mono tabular-nums text-slate-500">{formatDateTime(log.timestamp)}</span>
          <button
            type="button"
            onClick={handleDownloadActivityPdf}
            disabled={exportingSinglePdf}
            className="inline-flex items-center gap-1.5 h-8 px-3 bg-sky-600 text-white rounded-lg text-xs font-semibold hover:bg-sky-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {exportingSinglePdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            <span>Final Audit Report PDF</span>
          </button>
        </div>
      </div>

      {/* 5 Ws Audit Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Date &amp; Time</p>
          <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">{formatDateTime(log.timestamp)}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Who Performed</p>
          <p className="font-semibold text-slate-900 mt-0.5">{formatActorInline(log.actor)}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">When</p>
          <p className="font-medium text-slate-800 mt-0.5">{log.when || log.stage}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">What Action</p>
          <p className="font-semibold text-slate-900 mt-0.5">{log.action}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">View Details / Purpose</p>
          <p className="font-medium text-slate-800 mt-0.5">{sanitizeAuditDisplayText(log.why) || 'Audit compliance record'}</p>
        </div>
      </div>

      {/* Who Initiated & Performed By */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Performed By (This Activity)</p>
          <p className="text-sm font-semibold text-slate-900">{log.actor.name}</p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {log.actor.employeeId && (
              <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono font-semibold text-primary tabular-nums">
                EMP: {log.actor.employeeId}
              </span>
            )}
            {log.actor.role && (
              <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-medium">{log.actor.role}</span>
            )}
          </div>
          {log.actor.email && <p className="text-[11px] font-mono text-slate-500">{log.actor.email}</p>}
        </div>

        <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/50 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">Who Initiated</p>
          {log.initiatedBy ? (
            <>
              <p className="text-sm font-semibold text-slate-900">{log.initiatedBy.name}</p>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {log.initiatedBy.employeeId && (
                  <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono font-semibold text-primary tabular-nums">
                    EMP: {log.initiatedBy.employeeId}
                  </span>
                )}
                {log.initiatedBy.role && (
                  <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-medium">
                    {log.initiatedBy.role}
                  </span>
                )}
              </div>
              {log.initiatedBy.email && (
                <p className="text-[11px] font-mono text-slate-600">{log.initiatedBy.email}</p>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-600">{formatActorInline(log.actor)}</p>
          )}
        </div>
      </div>

      {/* All Involved in This Activity */}
      <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-primary" />
          <span>All People Involved in This Activity ({log.involvedParties.length})</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {log.involvedParties.map((p, idx) => (
            <div key={idx} className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-[11px] text-slate-700">
              <span className="font-semibold text-primary">{p.roleInActivity}:</span>{' '}
              <span className="font-semibold text-slate-900">{p.name}</span>
              {p.employeeId && <span className="font-mono text-slate-500"> [{p.employeeId}]</span>}
              {p.email && <span className="font-mono text-slate-500"> ({p.email})</span>}
            </div>
          ))}
        </div>
      </div>

      {/* To Whom Triggered & Completion / Again Trigger 2nd Party */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3.5 rounded-lg border border-amber-200 bg-amber-50/50 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
            <BellRing className="w-3.5 h-3.5" />
            <span>To Whom It Triggered / Notified</span>
          </p>
          {log.notifiedOnFinish.length > 0 ? (
            <ul className="space-y-1 text-xs text-slate-800">
              {log.notifiedOnFinish.map((n, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="text-amber-700 font-bold">•</span>
                  <span>{n}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">No external notification triggered at this step.</p>
          )}
        </div>

        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50/50 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
            <ArrowRightCircle className="w-3.5 h-3.5" />
            <span>Completion &amp; Again Trigger 2nd Party</span>
          </p>
          <p className="text-xs font-medium text-slate-800">
            {sanitizeAuditDisplayText(log.nextAfterFinish) || 'No further workflow handoff required.'}
          </p>
        </div>
      </div>

      {/* Field Changes */}
      {Array.isArray(safeChanges) && safeChanges.length > 0 && (
        <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200 space-y-1 text-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">View Details (Field Changes)</p>
          {safeChanges.map((c, idx) => (
            <div key={idx} className="flex flex-wrap gap-1.5 font-mono">
              <span className="font-semibold text-slate-900">{c.field}:</span>
              <span className="text-rose-600 line-through">{String(c.from ?? '—')}</span>
              <span className="text-slate-400">&rarr;</span>
              <span className="text-emerald-700 font-semibold">{String(c.to ?? '—')}</span>
            </div>
          ))}
        </div>
      )}

      {/* Additional Metadata */}
      {detailPairs.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-xs">
          {detailPairs.map((pair, idx) => (
            <div key={idx}>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{pair.label}</p>
              <p className="text-slate-800 font-medium break-words mt-0.5">{pair.value}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const HistoryActionIcon: React.FC<{ stage: LifecycleStage; action: string }> = ({ stage, action }) => {
  const act = action.toLowerCase();
  if (stage === 'Closing' || act.includes('completed') || act.includes('closed')) {
    return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />;
  }
  if (stage === 'Review / Signature' || act.includes('signed')) {
    return <PenTool className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />;
  }
  if (act.includes('email') || act.includes('assigned') || act.includes('started signing') || act.includes('notif')) {
    return <Mail className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />;
  }
  if (stage === 'In Progress' && act.includes('opened')) {
    return <FileText className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />;
  }
  return <FileText className="w-4 h-4 text-orange-700 shrink-0 mt-0.5" />;
};

export const AuditLifecyclePanel: React.FC<AuditLifecyclePanelProps> = ({
  summary,
  compact = false,
  onExportCsv,
  title
}) => {
  const { branding } = useAuth();
  const [viewMode, setViewMode] = useState<'final_report' | 'lifecycle_trace'>('final_report');
  const [exportingPdf, setExportingPdf] = useState(false);

  const cleanReportTitle =
    normalizeSyMetricText(sanitizeReportBrandName(summary.entityTitle)) || 'Audit Report';
  const initiatorLine = [
    normalizeSyMetricText(summary.initiatedBy.name),
    summary.initiatedBy.employeeId ? `[${summary.initiatedBy.employeeId}]` : '',
    summary.initiatedBy.email ? `(${summary.initiatedBy.email})` : ''
  ]
    .filter(Boolean)
    .join(' ');
  const createdDateStr = formatIsoDateOnly(
    summary.initiatedBy.timestamp || summary.events[0]?.timestamp
  );
  const generatedDateStr = formatIsoDateOnly(new Date());

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      await generateFinalAuditReportPdf(summary, branding);
      toast.success('Final Audit Report PDF downloaded');
    } catch (err) {
      console.error('Failed to generate Final Audit Report PDF:', err);
      toast.error('Failed to generate Final Audit Report PDF');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Lifecycle Summary Overview */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-primary/10 text-primary border border-primary/20">
              <History className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  {title || 'End-to-End Activity & Audit Lifecycle'}
                </h3>
                <span
                  className={cn(
                    'px-2.5 py-0.5 rounded-full text-[11px] font-medium border',
                    summary.isClosed
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  )}
                >
                  {sanitizeAuditDisplayText(summary.currentStatus)}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {cleanReportTitle} • {summary.events.length} tracked steps
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5">
              <button
                type="button"
                aria-pressed={viewMode === 'final_report'}
                onClick={() => setViewMode('final_report')}
                className={cn(
                  'px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0',
                  viewMode === 'final_report'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Final Audit Report
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'lifecycle_trace'}
                onClick={() => setViewMode('lifecycle_trace')}
                className={cn(
                  'px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0',
                  viewMode === 'lifecycle_trace'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Full Lifecycle Trace
              </button>
            </div>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exportingPdf}
              className="flex items-center gap-1.5 h-8 px-3 bg-sky-600 text-white rounded-lg text-xs font-semibold hover:bg-sky-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span>Final Audit Report PDF</span>
            </button>
            <button
              type="button"
              onClick={onExportCsv || (() => exportLifecycleCsv(summary, 'lifecycle_audit'))}
              className="flex items-center gap-1.5 h-8 px-3 border border-slate-200 bg-white text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'final_report' ? (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5">
              <div className="space-y-1.5">
                <h2 className="text-xl font-semibold text-sky-700 leading-snug">
                  {cleanReportTitle}
                </h2>
                <div className="flex items-center justify-between text-xs text-slate-800">
                  <span className="font-medium">Final Audit Report</span>
                  <span className="font-mono tabular-nums text-slate-600">{generatedDateStr}</span>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-300 rounded-lg px-4 py-3 text-xs">
                <dl className="grid grid-cols-[120px_1fr] gap-y-2 gap-x-4">
                  <dt className="text-slate-600 font-medium">Created:</dt>
                  <dd className="text-slate-900 font-mono tabular-nums">{createdDateStr}</dd>

                  <dt className="text-slate-600 font-medium">By:</dt>
                  <dd className="text-slate-900">{initiatorLine}</dd>

                  <dt className="text-slate-600 font-medium">Status:</dt>
                  <dd className="text-slate-900 font-medium">{sanitizeAuditDisplayText(summary.currentStatus)}</dd>
                </dl>
              </div>

              {/* "<Report Title>" History */}
              <div className="space-y-4 pt-2">
                <h3 className="text-base font-semibold text-slate-900">
                  &ldquo;{cleanReportTitle}&rdquo; History
                </h3>

                {summary.events.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 border border-slate-200 rounded-lg px-4 bg-slate-50">
                    No activity history recorded yet.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {summary.events.map((ev, idx) => {
                      const safeEvChanges = sanitizeAuditChanges(ev.changes);
                      const conciseHandoff = formatConciseHandoff(ev.notifiedOnFinish, ev.nextAfterFinish);
                      return (
                      <div key={`${ev.id || 'ev'}-${idx}`} className="flex items-start gap-3">
                        <HistoryActionIcon stage={ev.stage} action={ev.action} />
                        <div className="space-y-0.5 text-xs">
                          <p className="text-slate-900 leading-snug">
                            <span className="font-mono tabular-nums font-semibold text-slate-500 mr-1.5">
                              Step {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="font-semibold text-slate-800 mr-1.5">[{ev.stage}]</span>
                            <span className="font-medium text-slate-900">{normalizeSyMetricText(sanitizeAuditDisplayText(ev.action))}</span>
                            <span className="text-slate-700">
                              {' '}— Performed by{' '}
                              <span className="font-semibold text-slate-900">{normalizeSyMetricText(ev.actor.name)}</span>
                              {ev.actor.employeeId ? (
                                <span className="font-mono tabular-nums text-slate-700"> [EMP ID: {ev.actor.employeeId}]</span>
                              ) : null}
                              {ev.actor.email ? (
                                <span className="font-mono text-slate-600"> ({ev.actor.email})</span>
                              ) : null}
                            </span>
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-600">
                            {ev.timestamp ? formatAuditTimestamp(ev.timestamp) : 'Timestamp unavailable'}
                            {ev.why ? ` — ${normalizeSyMetricText(sanitizeAuditDisplayText(ev.why))}` : ''}
                          </p>
                          {conciseHandoff && (
                            <p className="text-[11px] text-slate-700">
                              {normalizeSyMetricText(conciseHandoff)}
                            </p>
                          )}
                          {Array.isArray(safeEvChanges) && safeEvChanges.length > 0 && (
                            <div className="pt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-700">
                              {safeEvChanges.map((c, cIdx) => (
                                <span key={cIdx}>
                                  <span className="font-semibold text-slate-800">{sanitizeAuditDisplayText(c.field)}:</span>{' '}
                                  <span className="text-rose-700 line-through">{String(c.from ?? '—')}</span>{' '}
                                  &rarr;{' '}
                                  <span className="text-emerald-700 font-semibold">{String(c.to ?? '—')}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
        </div>
      ) : (
        <React.Fragment>
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">

        {/* Key Ownership Cards: Who Initiated -> To Whom Triggered -> Completion Details */}
        <div className={cn('grid gap-3', compact ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-3')}>
          <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/50 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">Who Initiated</p>
            <p className="text-sm font-semibold text-slate-900">{summary.initiatedBy.name}</p>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              {summary.initiatedBy.employeeId && (
                <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono font-semibold text-slate-800 tabular-nums">
                  ID: {summary.initiatedBy.employeeId}
                </span>
              )}
              {summary.initiatedBy.role && (
                <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-medium">
                  {summary.initiatedBy.role}
                </span>
              )}
            </div>
            {summary.initiatedBy.email && (
              <p className="text-[11px] font-mono text-slate-600 truncate">{summary.initiatedBy.email}</p>
            )}
            <p className="text-[11px] text-slate-500 pt-0.5 tabular-nums">
              Initiated: {summary.initiatedBy.timestamp ? formatDateTime(summary.initiatedBy.timestamp) : 'N/A'}
            </p>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {summary.participant ? 'To Whom Triggered & Assessor' : 'To Whom Triggered / Trainer'}
            </p>
            {summary.participant && (
              <div className="pb-1 border-b border-dashed border-slate-200">
                <p className="text-xs font-semibold text-slate-900">
                  Trainee: {summary.participant.name}
                  {summary.participant.employeeId ? ` (${summary.participant.employeeId})` : ''}
                </p>
                <p className="text-[11px] text-slate-500">
                  {summary.participant.email || '—'}
                  {summary.participant.department ? ` • ${summary.participant.department}` : ''}
                </p>
              </div>
            )}
            {summary.assignedOwner ? (
              <div>
                <p className="text-xs font-semibold text-slate-900 flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>{summary.assignedOwner.name}</span>
                  {summary.assignedOwner.employeeId && (
                    <span className="font-mono text-[11px] text-slate-500">
                      ({summary.assignedOwner.employeeId})
                    </span>
                  )}
                </p>
                {summary.assignedOwner.email && (
                  <p className="text-[11px] font-mono text-slate-500 truncate">{summary.assignedOwner.email}</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">Not assigned</p>
            )}
          </div>

          <div
            className={cn(
              'p-3.5 rounded-lg border space-y-1',
              summary.closedBy ? 'border-emerald-200 bg-emerald-50/50' : 'border-amber-200 bg-amber-50/50'
            )}
          >
            <p
              className={cn(
                'text-[11px] font-semibold uppercase tracking-wider',
                summary.closedBy ? 'text-emerald-700' : 'text-amber-700'
              )}
            >
              Completion Details
            </p>
            {summary.closedBy ? (
              <>
                <p className="text-sm font-semibold text-slate-900">{summary.closedBy.name}</p>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                  {summary.closedBy.employeeId && (
                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono font-semibold text-slate-800 tabular-nums">
                      ID: {summary.closedBy.employeeId}
                    </span>
                  )}
                  {summary.closedBy.role && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium">
                      {summary.closedBy.role}
                    </span>
                  )}
                </div>
                {summary.closedBy.email && (
                  <p className="text-[11px] font-mono text-slate-600 truncate">{summary.closedBy.email}</p>
                )}
                <p className="text-[11px] text-slate-500 pt-0.5 tabular-nums">
                  Completed: {summary.closedBy.timestamp ? formatDateTime(summary.closedBy.timestamp) : 'Completed'}
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-amber-900">Pending Completion</p>
                <p className="text-xs text-amber-800/80">{sanitizeAuditDisplayText(summary.currentStatus)}</p>
              </>
            )}
          </div>
        </div>

        {/* All Involved Parties + Notifications & Next Handoff */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-primary" />
              <span>All People Involved ({summary.allInvolvedParties.length})</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {summary.allInvolvedParties.map((p, idx) => (
                <div key={idx} className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 text-[11px] text-slate-700">
                  <span className="font-semibold text-primary">{p.roleInActivity}:</span>{' '}
                  <span className="font-semibold text-slate-900">{p.name}</span>
                  {p.employeeId && <span className="font-mono text-slate-500"> [{p.employeeId}]</span>}
                  {p.email && <span className="font-mono text-slate-500"> ({p.email})</span>}
                </div>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <BellRing className="w-3.5 h-3.5 text-amber-600" />
              <span>To Whom Triggered &amp; Again Trigger 2nd Party</span>
            </p>
            {summary.notificationsSummary.length > 0 && (
              <div className="space-y-0.5 text-[11px]">
                <p className="font-semibold text-amber-800">Triggered / Notified Recipients:</p>
                {summary.notificationsSummary.map((n, idx) => (
                  <p key={idx} className="text-slate-700">• {n}</p>
                ))}
              </div>
            )}
            <div className="pt-1 border-t border-dashed border-slate-200 text-[11px]">
              <span className="font-semibold text-emerald-700">Completion &amp; 2nd Party Follow-Up: </span>
              <span className="font-medium text-slate-800">{sanitizeAuditDisplayText(summary.nextStepSummary)}</span>
            </div>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        {summary.metrics && summary.metrics.length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 pt-1">
            {summary.metrics.map((m, idx) => (
              <div key={idx} className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{m.label}</p>
                <p className="text-xs font-semibold text-slate-900 mt-0.5 truncate tabular-nums" title={m.value}>
                  {m.value}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Step-by-Step Chronological Timeline */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">
          Chronological Activity Timeline (Initiation &rarr; Involved Parties &rarr; Notifications &rarr; Next Owner &rarr; Closure)
        </h4>

        {summary.events.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 border border-slate-200 rounded-lg bg-slate-50">
            No lifecycle events available for this record yet.
          </div>
        ) : (
          <div className="relative pl-6 space-y-4 before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
            {summary.events.map((ev: LifecycleTimelineEvent, idx: number) => {
              const detailPairs = formatDetailEntries(ev.details);
              const safeEvChanges = sanitizeAuditChanges(ev.changes);
              return (
                <div key={`${ev.id || 'ev'}-${idx}`} className="relative">
                  {/* Timeline node */}
                  <div
                    className={cn(
                      'absolute -left-6 top-1 w-6 h-6 rounded-full flex items-center justify-center ring-4 ring-white shadow-2xs',
                      getStageDotClass(ev.stage)
                    )}
                    title={ev.stage}
                  >
                    <StageIcon stage={ev.stage} />
                  </div>

                  <div className="border border-slate-200 rounded-lg p-3.5 bg-white hover:bg-slate-50/70 transition-colors space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-mono font-semibold text-slate-500 tabular-nums">
                          #{String(idx + 1).padStart(2, '0')}
                        </span>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-full border text-[11px] font-medium',
                            getStageBadgeClass(ev.stage)
                          )}
                        >
                          {ev.stage}
                        </span>
                        <span className="text-sm font-semibold text-slate-900">{sanitizeAuditDisplayText(ev.action)}</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {ev.timestamp ? formatDateTime(ev.timestamp) : 'Timestamp unavailable'}
                      </span>
                    </div>

                    {/* Actor & Initiator Full Identity */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-500">Performed by:</span>
                        <span className="font-semibold text-slate-900">{ev.actor.name}</span>
                        {ev.actor.employeeId && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-mono font-semibold text-primary tabular-nums">
                            EMP: {ev.actor.employeeId}
                          </span>
                        )}
                        {ev.actor.email && (
                          <span className="text-[11px] font-mono text-slate-500">({ev.actor.email})</span>
                        )}
                        {ev.actor.role && (
                          <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-medium">
                            {ev.actor.role}
                          </span>
                        )}
                      </div>
                      {ev.initiatedBy && ev.initiatedBy.name !== ev.actor.name && (
                        <div className="text-[11px] text-slate-500">
                          Who Initiated: <span className="font-semibold text-slate-900">{formatActorInline(ev.initiatedBy)}</span>
                        </div>
                      )}
                    </div>

                    {/* Purpose & Timing Context */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 text-[11px]">
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">Stage Timing</span>
                        <span className="font-medium text-slate-800">{ev.when || ev.stage}</span>
                      </div>
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">View Details / Purpose</span>
                        <span className="font-medium text-slate-800">{sanitizeAuditDisplayText(ev.why)}</span>
                      </div>
                    </div>

                    {/* All Involved in This Single Activity */}
                    {ev.involvedParties && ev.involvedParties.length > 0 && (
                      <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                          <Users className="w-3 h-3 text-primary" />
                          <span>Involved ({ev.involvedParties.length})</span>
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {ev.involvedParties.map((p, pIdx) => (
                            <span
                              key={pIdx}
                              className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] text-slate-700"
                            >
                              <strong className="text-primary">{sanitizeAuditDisplayText(p.roleInActivity)}:</strong> {p.name}
                              {p.employeeId ? ` [${p.employeeId}]` : ''}
                              {p.email ? ` (${p.email})` : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* To Whom Triggered & Completion / Again Trigger 2nd Party */}
                    {(ev.notifiedOnFinish?.length || ev.nextAfterFinish) && (
                      <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50/50 space-y-1 text-[11px]">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-800 flex items-center gap-1">
                          <BellRing className="w-3 h-3" />
                          <span>To Whom Triggered &amp; Next Step</span>
                        </p>
                        <p className="font-medium text-slate-800">
                          {normalizeSyMetricText(formatConciseHandoff(ev.notifiedOnFinish, ev.nextAfterFinish))}
                        </p>
                      </div>
                    )}

                    {/* Field Changes Diffs */}
                    {Array.isArray(safeEvChanges) && safeEvChanges.length > 0 && (
                      <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-1 text-[11px]">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Field Changes</p>
                        {safeEvChanges.map((c, cIdx) => (
                          <div key={cIdx} className="flex flex-wrap items-center gap-1.5 font-mono">
                            <span className="font-semibold text-slate-900">{sanitizeAuditDisplayText(c.field)}:</span>
                            <span className="text-rose-600 line-through">{String(c.from ?? '—')}</span>
                            <span className="text-slate-400">&rarr;</span>
                            <span className="text-emerald-700 font-semibold">{String(c.to ?? '—')}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* All Metadata Details */}
                    {detailPairs.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5 pt-2 border-t border-dashed border-slate-200 text-[11px]">
                        {detailPairs.map((pair, pIdx) => (
                          <div key={pIdx} className="flex flex-col">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              {pair.label}
                            </span>
                            <span className="text-slate-800 break-words font-medium">{pair.value}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </React.Fragment>
      )}
    </div>
  );
};
