import React, { useState, useEffect } from 'react';
import { Search, History, User, Shield, Clock, Download, Calendar, X, BellRing, ArrowRightCircle, Users, FileText, Loader2, FileCheck2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { firestoreService } from '../services/firestoreService';
import { trainingRegisterService } from '../services/trainingRegisterService';
import {
  Assignment,
  AuditLog,
  Department,
  Evaluation,
  Submission,
  Template,
  TrainingRegister,
  TrainingRegisterTemplateConfig,
  User as UserType
} from '../types';
import { formatAuditTimestamp, normalizeSyMetricText, cn } from '../lib/utils';
import { toast } from 'sonner';
import { AuditLifecyclePanel, SingleActivityDetailCard } from '../components/AuditLifecyclePanel';
import {
  buildEvaluationReportLifecycle,
  buildGenericEntityLifecycle,
  buildTemplateLifecycle,
  buildTrainingRegisterLifecycle,
  EnrichedAuditLog,
  enrichAuditLogEntry,
  formatActorInline,
  formatConciseHandoff,
  formatDetailEntries,
  LifecycleReportSummary,
  sanitizeAuditChanges,
  sanitizeAuditDetails,
  sanitizeAuditDisplayText
} from '../utils/auditLifecycle';
import {
  generateAuditLogsListPdf,
  generateFinalAuditReportPdf,
  generateSingleActivityAuditReportPdf
} from '../utils/finalAuditReportPdf';

export default function AuditLogs() {
  const { user: currentUser, branding } = useAuth();
  const [logs, setLogs] = useState<EnrichedAuditLog[]>([]);
  const [rawLogs, setRawLogs] = useState<AuditLog[]>([]);
  const [allUsers, setAllUsers] = useState<UserType[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [registers, setRegisters] = useState<TrainingRegister[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [templateConfig, setTemplateConfig] = useState<TrainingRegisterTemplateConfig | null>(null);
  const [selectedActivityLog, setSelectedActivityLog] = useState<EnrichedAuditLog | null>(null);
  const [selectedLifecycle, setSelectedLifecycle] = useState<LifecycleReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [entityFilter, setEntityFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState({
    start: '',
    end: ''
  });

  useEffect(() => {
    const loadData = async () => {
      try {
        const [l, u, subs, assigns, evals, regs, temps, depts, tmplCfg] = await Promise.all([
          firestoreService.getCollection<AuditLog>('auditLogs'),
          firestoreService.getCollection<UserType>('users'),
          firestoreService.getCollection<Submission>('submissions'),
          firestoreService.getCollection<Assignment>('assignments'),
          firestoreService.getCollection<Evaluation>('reviews'),
          firestoreService.getCollection<TrainingRegister>('training_registers'),
          firestoreService.getCollection<Template>('templates'),
          firestoreService.getCollection<Department>('departments'),
          trainingRegisterService.getTemplateConfig().catch(() => null)
        ]);

        const sorted = [...l].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        const enriched = sorted.map(log =>
          enrichAuditLogEntry(log, u, {
            submissions: subs,
            assignments: assigns,
            evaluations: evals,
            registers: regs,
            templates: temps,
            departments: depts,
            templateConfig: tmplCfg
          })
        );

        setRawLogs(sorted);
        setAllUsers(u);
        setSubmissions(subs);
        setAssignments(assigns);
        setEvaluations(evals);
        setRegisters(regs);
        setTemplates(temps);
        setDepartments(depts);
        setTemplateConfig(tmplCfg);
        setLogs(enriched);
        setLoading(false);
        await firestoreService.logActivity('Viewed Audit Logs', 'Audit Logs', {}, currentUser?.uid, currentUser?.email);
      } catch (error) {
        console.error('Error loading audit logs:', error);
        setLoading(false);
      }
    };
    loadData();
  }, []);

  const resolveLifecycleForLog = (log: EnrichedAuditLog): LifecycleReportSummary | null => {
    const subId = log.details?.submissionId || (log.resolvedEntityType === 'assessment_report' ? log.entityId : undefined);
    const assignId = log.details?.assignmentId || (log.resolvedEntityType === 'assignment' ? log.entityId : undefined);
    const regId = log.details?.registerId || (log.resolvedEntityType === 'training_register' ? log.entityId : undefined);
    const tmplId = log.details?.templateId || (log.resolvedEntityType === 'template' ? log.entityId : undefined);

    if (regId) {
      const reg = registers.find(r => r.id === regId);
      if (reg) {
        return buildTrainingRegisterLifecycle({
          register: reg,
          users: allUsers,
          logs: rawLogs,
          templateConfig
        });
      }
    }

    if (subId || assignId) {
      const sub = subId ? submissions.find(s => s.id === subId) : submissions.find(s => s.assignmentId === assignId);
      const assign = assignId
        ? assignments.find(a => a.id === assignId)
        : sub
        ? assignments.find(a => a.id === sub.assignmentId)
        : undefined;
      if (sub || assign) {
        const ev = sub ? evaluations.find(e => e.submissionId === sub.id) : undefined;
        const tmpl = templates.find(t => t.id === (sub?.templateId || assign?.templateId));
        return buildEvaluationReportLifecycle({
          submission: sub || null,
          assignment: assign || null,
          evaluation: ev || null,
          template: tmpl || null,
          users: allUsers,
          departments,
          logs: rawLogs,
          templateConfig
        });
      }
    }

    if (tmplId) {
      const tmpl = templates.find(t => t.id === tmplId);
      if (tmpl) {
        return buildTemplateLifecycle({
          template: tmpl,
          users: allUsers,
          logs: rawLogs
        });
      }
    }

    if (log.entityId) {
      return buildGenericEntityLifecycle({
        entityType: log.resolvedEntityType,
        entityId: log.entityId,
        entityTitle: log.entityTitle || log.entityId,
        logs: rawLogs,
        users: allUsers,
        context: {
          submissions,
          assignments,
          evaluations,
          registers,
          templates,
          departments,
          templateConfig
        }
      });
    }

    return null;
  };

  const openActivityInspector = (log: EnrichedAuditLog) => {
    setSelectedActivityLog(log);
    setSelectedLifecycle(resolveLifecycleForLog(log));
  };

  const handleDownloadRowAuditPdf = async (log: EnrichedAuditLog, lifecycleOverride?: LifecycleReportSummary | null) => {
    setExportingPdf(true);
    try {
      const lifecycle = lifecycleOverride !== undefined ? lifecycleOverride : resolveLifecycleForLog(log);
      if (lifecycle) {
        await generateFinalAuditReportPdf(lifecycle, branding);
      } else {
        await generateSingleActivityAuditReportPdf(log, branding);
      }
      toast.success('Final Audit Report PDF downloaded');
    } catch (error) {
      console.error('Error generating Final Audit Report PDF:', error);
      toast.error('Failed to generate Final Audit Report PDF');
    } finally {
      setExportingPdf(false);
    }
  };

  const filteredLogs = logs.filter(log => {
    const resolvedType = log.resolvedEntityType;
    const matchesEntity = entityFilter === 'all' || resolvedType === entityFilter;
    if (!matchesEntity) return false;

    if (searchQuery.trim()) {
      const involvedText = log.involvedParties
        .map(p => `${p.roleInActivity} ${p.name} ${p.email || ''} ${p.employeeId || ''}`)
        .join(' ');
      const safeDetails = sanitizeAuditDetails(log.details);
      const safeChanges = sanitizeAuditChanges(log.changes) || [];
      const searchStr = `${log.stage} ${log.when} ${sanitizeAuditDisplayText(log.why)} ${sanitizeAuditDisplayText(log.action)} ${log.module} ${resolvedType} ${log.entityId || ''} ${log.entityTitle || ''} ${log.actor.name} ${log.actor.email} ${log.actor.employeeId || ''} ${log.actor.role || ''} ${involvedText} ${log.notifiedOnFinish.join(' ')} ${sanitizeAuditDisplayText(log.nextAfterFinish)} ${JSON.stringify(safeDetails)} ${JSON.stringify(safeChanges)}`.toLowerCase();
      if (!searchStr.includes(searchQuery.trim().toLowerCase())) {
        return false;
      }
    }
    
    if (dateFilter.start) {
      if (new Date(log.timestamp) < new Date(dateFilter.start)) return false;
    }
    if (dateFilter.end) {
      const endDate = new Date(dateFilter.end);
      endDate.setHours(23, 59, 59, 999);
      if (new Date(log.timestamp) > endDate) return false;
    }
    
    return true;
  });

  const handleSearch = () => {
    toast.success(`Showing ${filteredLogs.length} matching audit log${filteredLogs.length === 1 ? '' : 's'}`);
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setEntityFilter('all');
    setDateFilter({ start: '', end: '' });
  };

  const handleDownloadPdf = async () => {
    if (filteredLogs.length === 0) {
      toast.error('No audit logs to export');
      return;
    }
    setExportingPdf(true);
    try {
      await generateAuditLogsListPdf(
        filteredLogs,
        'System Audit Logs — Final Audit Report',
        branding,
        {
          filenamePrefix: 'system_audit_final_report',
          status: `${filteredLogs.length} Audited Event${filteredLogs.length === 1 ? '' : 's'}`
        }
      );
      toast.success('Final Audit Report PDF downloaded');
    } catch (error) {
      console.error('Error generating Audit Report PDF:', error);
      toast.error('Failed to generate Final Audit Report PDF');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadCSV = () => {
    if (filteredLogs.length === 0) {
      toast.error('No logs to download');
      return;
    }

    const headers = [
      'Step',
      'Stage',
      'Timestamp',
      'When (Timing / Context)',
      'Who Initiated',
      'Performed By (Name)',
      'Performed By Employee ID',
      'Performed By Email ID',
      'Performed By Role',
      'Action',
      'View Details / Purpose',
      'Module',
      'Entity Type',
      'Entity / Report ID',
      'Entity Title',
      'All Involved in Activity',
      'To Whom Triggered / Notified',
      'Completion & Again Trigger 2nd Party',
      'Field Changes',
      'View Details (Metadata)'
    ];
    const csvContent = [
      headers.join(','),
      ...filteredLogs.map((log, index) => {
        const details = formatDetailEntries(log.details).map(d => `${d.label}: ${d.value}`).join(' | ').replace(/"/g, '""');
        const safeChanges = sanitizeAuditChanges(log.changes) || [];
        const changes = safeChanges.map(c => `${c.field}: ${c.from ?? '-'} -> ${c.to ?? '-'}`).join('; ').replace(/"/g, '""');
        const involved = log.involvedParties
          .map(p => `${p.roleInActivity}: ${p.name}${p.employeeId ? ` [${p.employeeId}]` : ''}${p.email ? ` (${p.email})` : ''}`)
          .join(' | ')
          .replace(/"/g, '""');
        const notified = log.notifiedOnFinish.join(' | ').replace(/"/g, '""');
        return [
          `"${String(index + 1).padStart(2, '0')}"`,
          `"${log.stage}"`,
          `"${formatAuditTimestamp(log.timestamp)}"`,
          `"${(log.when || '').replace(/"/g, '""')}"`,
          `"${normalizeSyMetricText(log.initiatedBy ? formatActorInline(log.initiatedBy) : formatActorInline(log.actor)).replace(/"/g, '""')}"`,
          `"${normalizeSyMetricText(log.actor.name).replace(/"/g, '""')}"`,
          `"${(log.actor.employeeId || '—').replace(/"/g, '""')}"`,
          `"${(log.actor.email || '—').replace(/"/g, '""')}"`,
          `"${(log.actor.role || '').replace(/"/g, '""')}"`,
          `"${normalizeSyMetricText(sanitizeAuditDisplayText(log.action)).replace(/"/g, '""')}"`,
          `"${normalizeSyMetricText(sanitizeAuditDisplayText(log.why)).replace(/"/g, '""')}"`,
          `"${log.module}"`,
          `"${log.resolvedEntityType}"`,
          `"${log.entityId || ''}"`,
          `"${normalizeSyMetricText(log.entityTitle || '').replace(/"/g, '""')}"`,
          `"${involved}"`,
          `"${notified}"`,
          `"${normalizeSyMetricText(sanitizeAuditDisplayText(log.nextAfterFinish)).replace(/"/g, '""')}"`,
          `"${changes}"`,
          `"${details}"`
        ].join(',');
      })
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `audit_logs_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('Audit logs downloaded successfully');
  };

  const entityCounts = {
    all: logs.length,
    assessment_report: logs.filter(l => l.resolvedEntityType === 'assessment_report').length,
    training_register: logs.filter(l => l.resolvedEntityType === 'training_register').length,
    template: logs.filter(l => l.resolvedEntityType === 'template').length,
    assignment: logs.filter(l => l.resolvedEntityType === 'assignment').length,
    system: logs.filter(l => l.resolvedEntityType === 'system').length,
  };

  const stats = {
    total: logs.length,
    today: logs.filter(l => new Date(l.timestamp).toDateString() === new Date().toDateString()).length,
    users: new Set(logs.map(l => l.userId)).size,
    modules: new Set(logs.map(l => l.module)).size
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">System Audit Logs</h1>
          <p className="text-sm text-slate-500 mt-1">
            Full traceability showing who initiated, all involved people, who was notified on completion, and who gets the workflow next.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Logs', value: stats.total, icon: History, color: 'text-blue-600', bg: 'bg-blue-50 border-blue-200' },
          { label: 'Today\'s Activity', value: stats.today, icon: Clock, color: 'text-emerald-600', bg: 'bg-emerald-50 border-emerald-200' },
          { label: 'Active Users', value: stats.users, icon: User, color: 'text-amber-600', bg: 'bg-amber-50 border-amber-200' },
          { label: 'Modules Tracked', value: stats.modules, icon: Shield, color: 'text-indigo-600', bg: 'bg-indigo-50 border-indigo-200' },
        ].map((stat, i) => (
          <div key={i} className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3.5">
            <div className={cn("w-10 h-10 rounded-lg border flex items-center justify-center shrink-0", stat.bg)}>
              <stat.icon className={cn("w-5 h-5", stat.color)} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider truncate">{stat.label}</p>
              <p className="text-2xl font-semibold text-slate-900 tabular-nums mt-0.5">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50/60 flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input 
              type="text"
              aria-label="Search audit logs"
              placeholder="Search by user name, employee ID, notified recipient, next owner, action..."
              className="w-full h-10 pl-9 pr-4 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <select
              aria-label="Filter by entity type"
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              className="h-10 px-3 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              <option value="all">All Report / Entity Types ({entityCounts.all})</option>
              <option value="assessment_report">Evaluation Reports ({entityCounts.assessment_report})</option>
              <option value="training_register">Training Registers ({entityCounts.training_register})</option>
              <option value="template">Templates ({entityCounts.template})</option>
              <option value="assignment">Assignments ({entityCounts.assignment})</option>
              <option value="system">System / Auth ({entityCounts.system})</option>
            </select>
            <div className="relative flex-1 sm:flex-none sm:w-36">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              <input 
                type="date"
                aria-label="Start date"
                className="w-full h-10 pl-8 pr-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 tabular-nums"
                value={dateFilter.start}
                onChange={(e) => setDateFilter({ ...dateFilter, start: e.target.value })}
              />
            </div>
            <span className="text-slate-400 text-xs font-medium">to</span>
            <div className="relative flex-1 sm:flex-none sm:w-36">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              <input 
                type="date"
                aria-label="End date"
                className="w-full h-10 pl-8 pr-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 tabular-nums"
                value={dateFilter.end}
                onChange={(e) => setDateFilter({ ...dateFilter, end: e.target.value })}
              />
            </div>
            {(dateFilter.start || dateFilter.end || searchQuery || entityFilter !== 'all') && (
              <button 
                type="button"
                onClick={handleClearFilters}
                className="h-10 w-10 inline-flex items-center justify-center bg-white border border-slate-200 hover:bg-slate-100 rounded-lg text-slate-500 transition-colors"
                title="Clear all filters"
                aria-label="Clear all filters"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button 
              type="button"
              onClick={handleSearch}
              className="h-10 flex items-center gap-1.5 px-3.5 bg-primary text-primary-foreground rounded-lg font-medium hover:bg-primary/90 transition-colors whitespace-nowrap shrink-0 text-xs"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exportingPdf}
              className="h-10 flex items-center gap-1.5 px-3.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 text-xs"
            >
              {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span>Final Audit Report PDF</span>
            </button>
            <button 
              type="button"
              onClick={handleDownloadCSV}
              className="h-10 flex items-center gap-1.5 px-3.5 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0 text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[68vh]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200">
              <tr className="text-slate-500 text-xs uppercase tracking-wider">
                <th className="px-4 py-3.5 font-semibold whitespace-nowrap">Step</th>
                <th className="px-4 py-3.5 font-semibold whitespace-nowrap">Stage &amp; Timestamp</th>
                <th className="px-4 py-3.5 font-semibold whitespace-nowrap">Who Initiated &amp; Performed By</th>
                <th className="px-4 py-3.5 font-semibold">Action &amp; View Details</th>
                <th className="px-4 py-3.5 font-semibold">To Whom Triggered &amp; Completion / 2nd Party</th>
                <th className="px-4 py-3.5 font-semibold">View Details &amp; Field Changes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.map((log, index) => {
                const detailPairs = formatDetailEntries(log.details);
                const safeChanges = sanitizeAuditChanges(log.changes);
                return (
                <tr key={log.id} className="hover:bg-slate-50/80 transition-colors align-top">
                  <td className="px-4 py-4 text-sm font-mono tabular-nums font-semibold text-slate-700">
                    {String(index + 1).padStart(2, '0')}
                  </td>
                  <td className="px-4 py-4 text-xs text-slate-500 whitespace-nowrap">
                    <p className="font-semibold text-slate-900">{log.stage}</p>
                    <p className="font-mono tabular-nums text-[11px] mt-0.5 text-slate-500">{formatAuditTimestamp(log.timestamp)}</p>
                    {log.when && (
                      <p className="text-[11px] text-slate-600 font-medium whitespace-normal max-w-[180px] mt-1">
                        When: {log.when}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-4 text-xs">
                    <div className="space-y-1 min-w-[190px]">
                      <div>
                        <p className="font-semibold text-slate-900">{normalizeSyMetricText(log.actor.name)}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Employee ID: <span className="font-mono tabular-nums font-semibold text-slate-800">{log.actor.employeeId || '—'}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Email ID: <span className="font-mono text-slate-800">{log.actor.email || '—'}</span>
                        </p>
                        {log.actor.role && (
                          <p className="text-[11px] text-primary font-medium mt-0.5">{log.actor.role}</p>
                        )}
                      </div>
                      {log.initiatedBy && log.initiatedBy.name !== log.actor.name && (
                        <div className="pt-1.5 border-t border-dashed border-slate-200">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-700">Initiated By</p>
                          <p className="text-[11px] font-medium text-slate-800">{normalizeSyMetricText(formatActorInline(log.initiatedBy))}</p>
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <div className="space-y-1.5 min-w-[160px]">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-block px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-semibold uppercase">
                          {log.stage}
                        </span>
                        <span className="inline-block px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-semibold uppercase">
                          {log.resolvedEntityType.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <span className={cn(
                        "inline-block px-2.5 py-0.5 rounded-full border text-[11px] font-medium uppercase",
                        log.action.toLowerCase().includes('delete') ? "bg-rose-50 text-rose-700 border-rose-200" :
                        log.action.toLowerCase().includes('create') || log.action.toLowerCase().includes('completed') ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                        log.action.toLowerCase().includes('update') ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-slate-50 text-slate-700 border-slate-200"
                      )}>
                        {log.action}
                      </span>
                      {log.why && (
                        <p className="text-[11px] text-slate-600 leading-snug bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200">
                          <span className="font-semibold text-slate-900">Details: </span>{sanitizeAuditDisplayText(log.why)}
                        </p>
                      )}
                      {log.entityTitle && <p className="text-xs font-semibold text-slate-900">{log.entityTitle}</p>}
                      {log.entityId && <p className="text-[11px] font-mono tabular-nums text-slate-500">ID: {log.entityId}</p>}
                      <div className="flex flex-wrap items-center gap-3 pt-0.5">
                        <button
                          type="button"
                          onClick={() => openActivityInspector(log)}
                          className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <History className="w-3 h-3" />
                          <span>Inspect Full Flow</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadRowAuditPdf(log)}
                          disabled={exportingPdf}
                          className="text-[11px] font-semibold text-sky-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
                          title="Download Final Audit Report PDF for this entry"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download PDF</span>
                        </button>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4 text-xs">
                    <div className="min-w-[260px] max-w-md space-y-2">
                      {/* All Involved */}
                      <div className="space-y-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                          <Users className="w-3 h-3 text-primary" />
                          <span className="tabular-nums">Involved ({log.involvedParties.length})</span>
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {log.involvedParties.slice(0, 4).map((p, pIdx) => (
                            <span key={pIdx} className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
                              <strong className="text-primary font-semibold">{sanitizeAuditDisplayText(p.roleInActivity)}:</strong> {p.name}
                            </span>
                          ))}
                          {log.involvedParties.length > 4 && (
                            <button
                              type="button"
                              onClick={() => openActivityInspector(log)}
                              className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-semibold hover:bg-blue-100 transition-colors"
                            >
                              +{log.involvedParties.length - 4} more
                            </button>
                          )}
                        </div>
                      </div>

                      {/* To Whom Triggered & Next Step */}
                      {(log.notifiedOnFinish.length > 0 || log.nextAfterFinish) && (
                        <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 space-y-0.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-800 flex items-center gap-1">
                            <BellRing className="w-3 h-3" />
                            <span>To Whom Triggered &amp; Next Step</span>
                          </p>
                          <p className="text-[11px] font-medium text-slate-800 leading-snug">
                            {normalizeSyMetricText(formatConciseHandoff(log.notifiedOnFinish, log.nextAfterFinish))}
                          </p>
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-4 text-xs text-slate-500">
                    <div className="min-w-[220px] max-w-md space-y-1.5">
                      {Array.isArray(safeChanges) && safeChanges.length > 0 && (
                        <div className="space-y-1 bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-[11px]">
                          {safeChanges.map((c: any, idx: number) => (
                            <div key={idx} className="flex flex-wrap gap-1.5">
                              <span className="font-semibold text-slate-900">{sanitizeAuditDisplayText(c.field)}:</span>
                              <span className="text-rose-600 line-through">{String(c.from ?? '-')}</span>
                              <span className="text-slate-400">-&gt;</span>
                              <span className="text-emerald-700 font-semibold">{String(c.to ?? '-')}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {detailPairs.length > 0 ? (
                        <div className="grid grid-cols-1 gap-y-1 text-[11px]">
                          {detailPairs.map((pair, idx) => (
                            <div key={idx}>
                              <span className="font-semibold text-slate-500">{pair.label}: </span>
                              <span className="text-slate-800 break-words">{pair.value}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        !safeChanges?.length && <span className="text-slate-400">—</span>
                      )}
                    </div>
                  </td>
                </tr>
              )})}

              {filteredLogs.length === 0 && !loading && (
                <tr>
                  <td colSpan={6} className="px-6 py-16 text-center text-sm text-slate-500">
                    No audit logs found matching your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Single Activity & Full Lifecycle Inspector Modal */}
      {(selectedActivityLog || selectedLifecycle) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-inspector-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white w-full max-w-5xl max-h-[90vh] rounded-xl border border-slate-200 shadow-xl flex flex-col overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 id="audit-inspector-title" className="text-lg font-semibold text-slate-900">
                  Activity Details &amp; End-to-End Workflow Traceability
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedLifecycle?.entityTitle || selectedActivityLog?.entityTitle || selectedActivityLog?.action}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => {
                  setSelectedActivityLog(null);
                  setSelectedLifecycle(null);
                }}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1 space-y-6">
              {selectedActivityLog && (
                <SingleActivityDetailCard log={selectedActivityLog} />
              )}
              {selectedLifecycle && (
                <AuditLifecyclePanel
                  summary={selectedLifecycle}
                  title="Complete Workflow Lifecycle (Initiation to Closure)"
                />
              )}
            </div>
            <div className="p-4 border-t border-slate-200 bg-slate-50/50 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedActivityLog(null);
                  setSelectedLifecycle(null);
                }}
                className="h-9 px-4 border border-slate-200 bg-white text-slate-700 rounded-lg text-xs font-medium hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors"
              >
                Close
              </button>
              {selectedActivityLog && (
                <button
                  type="button"
                  onClick={() => handleDownloadRowAuditPdf(selectedActivityLog, selectedLifecycle)}
                  disabled={exportingPdf}
                  className="h-9 px-4 bg-sky-600 text-white rounded-lg text-xs font-medium hover:bg-sky-700 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>Download Final Audit Report PDF</span>
                </button>
              )}
              {selectedLifecycle?.entityType === 'training_register' && (() => {
                const matchedReg = registers.find(r => r.id === selectedLifecycle.entityId);
                if (!matchedReg) return null;
                return (
                  <>
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={async () => {
                        setExportingPdf(true);
                        try {
                          await trainingRegisterService.generateTrainingRegisterPDF(matchedReg, branding);
                          toast.success('Training Register PDF downloaded');
                        } finally {
                          setExportingPdf(false);
                        }
                      }}
                      className="h-9 px-4 bg-primary text-primary-foreground rounded-lg text-xs font-medium hover:bg-primary/90 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={async () => {
                        setExportingPdf(true);
                        try {
                          await trainingRegisterService.generateTrainingRegisterPDF(matchedReg, branding, {
                            lifecycleSummary: selectedLifecycle
                          });
                          toast.success('Document with Final Audit Report downloaded');
                        } finally {
                          setExportingPdf(false);
                        }
                      }}
                      className="h-9 px-4 bg-indigo-600 text-white rounded-lg text-xs font-medium hover:bg-indigo-700 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      <span>Download Document with Final Audit Report</span>
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
