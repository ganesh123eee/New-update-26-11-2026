import React, { useState, useEffect } from 'react';
import { 
  Download, 
  FileSpreadsheet, 
  FileText, 
  Search,
  Filter,
  Loader2,
  Eye,
  X,
  ClipboardList,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  User,
  Award,
  Calendar,
  Layers,
  BarChart3,
  RefreshCw,
  History,
  BellRing,
  ArrowRightCircle,
  Users,
  FileCheck2
} from 'lucide-react';
import { toast } from 'sonner';
import { cn, formatAuditTimestamp, formatDate, formatDateTime, formatSignatureDate, formatId, formatQuestionnaireVersion, normalizeSyMetricText } from '../lib/utils';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import { firestoreService, where, inferAuditEntityType, AuditEntityCategory } from '../services/firestoreService';
import { trainingRegisterService } from '../services/trainingRegisterService';
import { Submission, Evaluation, Template, Assignment, User as UserType, Department, TrainingRegister, TrainingRegisterTemplateConfig, AuditLog } from '../types';
import { BrandLogo } from '../components/BrandLogo';
import { drawPdfBrandingHeader, sanitizeReportBrandName } from '../utils/pdfBranding';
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
  matchesSubmissionOrAssignmentLog,
  sanitizeAuditChanges,
  sanitizeAuditDetails,
  sanitizeAuditDisplayText
} from '../utils/auditLifecycle';
import {
  appendAuditLogsReportPagesToDoc,
  appendFinalAuditReportPagesToDoc,
  generateAuditLogsListPdf,
  generateFinalAuditReportPdf,
  generateSingleActivityAuditReportPdf
} from '../utils/finalAuditReportPdf';

export default function Reports() {
  const { user: currentUser, branding } = useAuth();
  const reportCompanyName = sanitizeReportBrandName(branding.companyName || branding.appName) || 'SyMetric Systems';
  const [exporting, setExporting] = useState(false);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [users, setUsers] = useState<UserType[]>([]);
  const [previewData, setPreviewData] = useState<{ title: string; headers: string[]; rows: any[] } | null>(null);
  const [selectedIndividualReport, setSelectedIndividualReport] = useState<any>(null);
  const [individualAuditLogs, setIndividualAuditLogs] = useState<AuditLog[]>([]);
  const [individualLifecycleSummary, setIndividualLifecycleSummary] = useState<LifecycleReportSummary | null>(null);
  
  // Tab navigation
  const [activeReportTab, setActiveReportTab] = useState<'summary' | 'custom' | 'audit'>('summary');

  // Report-Wise Audit Trail State
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditCategoryFilter, setAuditCategoryFilter] = useState<string>('all');
  const [selectedAuditEntityId, setSelectedAuditEntityId] = useState<string>('all');
  const [auditSearchText, setAuditSearchText] = useState<string>('');
  const [reportEntityOptions, setReportEntityOptions] = useState<Array<{ id: string; label: string; type: string }>>([]);
  const [auditSubmissions, setAuditSubmissions] = useState<Submission[]>([]);
  const [auditAssignments, setAuditAssignments] = useState<Assignment[]>([]);
  const [auditEvaluations, setAuditEvaluations] = useState<Evaluation[]>([]);
  const [auditRegisters, setAuditRegisters] = useState<TrainingRegister[]>([]);
  const [auditTemplates, setAuditTemplates] = useState<Template[]>([]);
  const [auditUsers, setAuditUsers] = useState<UserType[]>([]);
  const [auditDepartments, setAuditDepartments] = useState<Department[]>([]);
  const [auditTemplateConfig, setAuditTemplateConfig] = useState<TrainingRegisterTemplateConfig | null>(null);
  const [selectedReportAuditLog, setSelectedReportAuditLog] = useState<EnrichedAuditLog | null>(null);
  const [exportingAuditPdf, setExportingAuditPdf] = useState(false);
  const [auditModalSummary, setAuditModalSummary] = useState<LifecycleReportSummary | null>(null);
  const [auditModalLoading, setAuditModalLoading] = useState(false);

  // User Summary Report State
  const [summaryUserId, setSummaryUserId] = useState<string>('all');
  const [summaryUserFilterText, setSummaryUserFilterText] = useState<string>('');
  const [summaryDateRange, setSummaryDateRange] = useState<string>('all');
  const [summaryStartDate, setSummaryStartDate] = useState<string>('');
  const [summaryEndDate, setSummaryEndDate] = useState<string>('');
  const [summaryLoading, setSummaryLoading] = useState<boolean>(false);
  const [summaryReportData, setSummaryReportData] = useState<{
    userName: string;
    employeeId: string;
    email: string;
    departmentName: string;
    totalAssigned: number;
    totalCompleted: number;
    totalPass: number;
    totalFail: number;
    totalPending: number;
    passRate: string;
    items: Array<{
      sNo: number;
      title: string;
      type: string;
      assignedDate: string;
      completedDate: string;
      score: string;
      status: 'Pass' | 'Fail' | 'Pending Review' | 'In Progress' | 'Not Started';
      reviewer: string;
      employeeName?: string;
      submissionId?: string;
      assignmentId?: string;
      templateId?: string;
      employeeUid?: string;
    }>;
  } | null>(null);

  const [filters, setFilters] = useState({
    dateRange: 'all',
    startDate: '',
    endDate: '',
    departmentId: 'all',
    templateId: 'all',
    userId: 'all',
    status: 'all'
  });

  useEffect(() => {
    const loadFilters = async () => {
      const [depts, temps, allUsers] = await Promise.all([
        firestoreService.getCollection<Department>('departments'),
        firestoreService.getCollection<Template>('templates'),
        firestoreService.getCollection<UserType>('users')
      ]);
      setDepartments(depts);
      setTemplates(temps);
      setUsers(allUsers);
      handleGenerateSummaryReport(allUsers, depts, temps);
    };
    loadFilters();
  }, []);

  const loadReportAuditTrail = async () => {
    setAuditLoading(true);
    try {
      const [allLogs, allSubs, allRegs, allTemps, allAssigns, allUsers, allEvals, allDepts, tmplCfg] = await Promise.all([
        firestoreService.getCollection<AuditLog>('auditLogs'),
        firestoreService.getCollection<Submission>('submissions'),
        firestoreService.getCollection<TrainingRegister>('training_registers'),
        firestoreService.getCollection<Template>('templates'),
        firestoreService.getCollection<Assignment>('assignments'),
        firestoreService.getCollection<UserType>('users'),
        firestoreService.getCollection<Evaluation>('reviews'),
        firestoreService.getCollection<Department>('departments'),
        trainingRegisterService.getTemplateConfig().catch(() => null)
      ]);

      const sortedLogs = [...allLogs].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      setAuditLogs(sortedLogs);
      setAuditSubmissions(allSubs);
      setAuditAssignments(allAssigns);
      setAuditEvaluations(allEvals);
      setAuditRegisters(allRegs);
      setAuditTemplates(allTemps);
      setAuditUsers(allUsers);
      setAuditDepartments(allDepts);
      setAuditTemplateConfig(tmplCfg);

      const entityMap = new Map<string, { id: string; label: string; type: string }>();

      for (const sub of allSubs) {
        const emp = allUsers.find(u => u.uid === sub.employeeId);
        const assign = allAssigns.find(a => a.id === sub.assignmentId);
        const tmpl = allTemps.find(t => t.id === (sub.templateId || assign?.templateId));
        const tmplVer = formatQuestionnaireVersion(tmpl?.version);
        entityMap.set(sub.id, {
          id: sub.id,
          type: 'assessment_report',
          label: `Evaluation Report: ${emp?.displayName || sub.employeeId} - ${tmpl?.name || 'Assessment'}${tmplVer ? ` (${tmplVer})` : ''}`
        });
      }

      for (const reg of allRegs) {
        entityMap.set(reg.id, {
          id: reg.id,
          type: 'training_register',
          label: `Training Register: ${reg.trainingTitle || reg.id} (${reg.date})`
        });
      }

      for (const tmpl of allTemps) {
        if (!entityMap.has(tmpl.id)) {
          const tmplVer = formatQuestionnaireVersion(tmpl.version);
          entityMap.set(tmpl.id, {
            id: tmpl.id,
            type: 'template',
            label: `Questionnaire Template: ${tmpl.name}${tmplVer ? ` (${tmplVer})` : ''}`
          });
        }
      }

      for (const assign of allAssigns) {
        if (!entityMap.has(assign.id)) {
          const tmpl = allTemps.find(t => t.id === assign.templateId);
          const tmplVer = formatQuestionnaireVersion(tmpl?.version);
          entityMap.set(assign.id, {
            id: assign.id,
            type: 'assignment',
            label: `Assignment: ${tmpl?.name || assign.templateId}${tmplVer ? ` (${tmplVer})` : ''} (${formatDate(assign.createdAt || assign.startDate)})`
          });
        }
      }

      for (const log of sortedLogs) {
        if (log.entityId && !entityMap.has(log.entityId)) {
          const resolvedType = inferAuditEntityType(log);
          entityMap.set(log.entityId, {
            id: log.entityId,
            type: resolvedType,
            label: `${resolvedType.replace(/_/g, ' ')}: ${log.entityTitle || log.entityId}`
          });
        }
      }

      setReportEntityOptions(Array.from(entityMap.values()));
    } catch (error) {
      console.error('Failed to load report audit trail:', error);
      toast.error('Failed to load audit trail records.');
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    if (activeReportTab === 'audit') {
      loadReportAuditTrail();
    }
  }, [activeReportTab]);

  const applyFilters = (subs: Submission[], evals: Evaluation[], allUsers: UserType[], assigns: Assignment[]) => {
    let filteredSubs = [...subs];
    let filteredEvals = [...evals];

    // Filter by User
    if (filters.userId !== 'all') {
      filteredSubs = filteredSubs.filter(s => s.employeeId === filters.userId);
    }

    // Filter by Department
    if (filters.departmentId !== 'all') {
      const deptUsers = allUsers.filter(u => u.departmentId === filters.departmentId).map(u => u.uid);
      filteredSubs = filteredSubs.filter(s => deptUsers.includes(s.employeeId));
    }

    // Filter by Template
    if (filters.templateId !== 'all') {
      const templateAssigns = assigns.filter(a => a.templateId === filters.templateId).map(a => a.id);
      filteredSubs = filteredSubs.filter(s => templateAssigns.includes(s.assignmentId));
    }

    // Filter by Status
    if (filters.status !== 'all') {
      if (filters.status === 'pass' || filters.status === 'fail') {
        filteredEvals = filteredEvals.filter(e => e.result === filters.status);
        filteredSubs = filteredSubs.filter(s => filteredEvals.some(e => e.submissionId === s.id));
      } else if (filters.status === 'retest') {
        filteredEvals = filteredEvals.filter(e => e.retestRequired);
        filteredSubs = filteredSubs.filter(s => filteredEvals.some(e => e.submissionId === s.id));
      }
    }

    // Filter by Date
    if (filters.dateRange !== 'all' && filters.dateRange !== 'custom') {
      const now = new Date();
      let startDate = new Date();
      if (filters.dateRange === '30') startDate.setDate(now.getDate() - 30);
      else if (filters.dateRange === '90') startDate.setDate(now.getDate() - 90);
      else if (filters.dateRange === '365') startDate.setDate(now.getDate() - 365);
      
      filteredSubs = filteredSubs.filter(s => new Date(s.submittedAt) >= startDate);
    } else if (filters.dateRange === 'custom' && filters.startDate && filters.endDate) {
      const start = new Date(filters.startDate);
      const end = new Date(filters.endDate);
      end.setHours(23, 59, 59, 999);
      filteredSubs = filteredSubs.filter(s => {
        const date = new Date(s.submittedAt);
        return date >= start && date <= end;
      });
    }

    return { filteredSubs, filteredEvals };
  };

  const handleView = async (reportType: string) => {
    setExporting(true);
    try {
      const [subs, evals, allUsers, depts, temps, assigns] = await Promise.all([
        firestoreService.getCollection<Submission>('submissions'),
        firestoreService.getCollection<Evaluation>('reviews'),
        firestoreService.getCollection<UserType>('users'),
        firestoreService.getCollection<Department>('departments'),
        firestoreService.getCollection<Template>('templates'),
        firestoreService.getCollection<Assignment>('assignments')
      ]);

      let { filteredSubs, filteredEvals } = applyFilters(subs, evals, allUsers, assigns);

      // Sort by date descending (Date-wise)
      filteredSubs.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

      let data: any[] = [];
      let headers: string[] = [];

      if (reportType === 'Employee Report' || reportType === 'Custom Report') {
        headers = ['S.No', 'Employee ID', 'Employee Name', 'Department', 'Assessment', 'Submitted At', 'Score', 'Result', 'Reviewer', 'Actions'];
        data = filteredSubs.map((s, index) => {
          const user = allUsers.find(u => u.uid === s.employeeId);
          const dept = depts.find(d => d.id === user?.departmentId);
          const evalData = filteredEvals.find(e => e.submissionId === s.id);
          const assign = assigns.find(a => a.id === s.assignmentId);
          const template = temps.find(t => t.id === (s.templateId || assign?.templateId));
          const reviewer = allUsers.find(u => u.uid === evalData?.reviewerId);
          
          return [
            index + 1,
            user?.employeeId || 'N/A',
            user?.displayName || 'Unknown',
            dept?.name || 'N/A',
            template?.name || 'Unknown',
            formatDate(s.submittedAt),
            evalData ? evalData.finalScore.toFixed(1) : '-',
            evalData?.result || 'Pending',
            reviewer?.displayName === 'System Admin' ? (user?.displayName || 'Super Admin') : (reviewer?.displayName || '-'),
            { type: 'action', submissionId: s.id, assignmentId: s.assignmentId, disabled: !evalData }
          ];
        });
      } else if (reportType === 'Department Report') {
        headers = ['S.No', 'Department', 'Total Assessments', 'Completed', 'Pass Rate (%)', 'Avg Score'];
        data = depts.map((d, index) => {
          const deptUsers = allUsers.filter(u => u.departmentId === d.id).map(u => u.uid);
          const deptSubs = filteredSubs.filter(s => deptUsers.includes(s.employeeId));
          const deptEvals = filteredEvals.filter(e => deptSubs.some(s => s.id === e.submissionId));
          
          const total = deptSubs.length;
          const completed = deptSubs.filter(s => s.status === 'completed').length;
          const passes = deptEvals.filter(e => e.result === 'pass').length;
          const avgScore = deptEvals.length > 0 
            ? (deptEvals.reduce((sum, e) => sum + e.finalScore, 0) / deptEvals.length).toFixed(1)
            : '0';
          
          return [
            index + 1,
            d.name,
            total,
            completed,
            total > 0 ? ((passes / total) * 100).toFixed(1) : '0',
            avgScore
          ];
        });
      } else if (reportType === 'Assessment Report') {
        headers = ['S.No', 'Assessment Name', 'Trainer Name', 'Difficulty', 'Total Attempts', 'Avg Score', 'Pass Rate (%)'];
        data = temps.map((t, index) => {
          const templateAssigns = assigns.filter(a => a.templateId === t.id).map(a => a.id);
          const templateSubs = filteredSubs.filter(s => templateAssigns.includes(s.assignmentId));
          const templateEvals = filteredEvals.filter(e => templateSubs.some(s => s.id === e.submissionId));
          
          const total = templateSubs.length;
          const passes = templateEvals.filter(e => e.result === 'pass').length;
          const avgScore = templateEvals.length > 0 
            ? (templateEvals.reduce((sum, e) => sum + e.finalScore, 0) / templateEvals.length).toFixed(1)
            : '0';
 
          const reviewerId = templateEvals[0]?.reviewerId || (assigns.find(a => a.templateId === t.id)?.reviewerId);
          const reviewer = allUsers.find(u => u.uid === reviewerId);
          const trainerName = reviewer?.displayName || 'N/A';
 
          return [
            index + 1,
            t.name,
            trainerName,
            t.difficulty,
            total,
            avgScore,
            total > 0 ? ((passes / total) * 100).toFixed(1) : '0'
          ];
        });
      } else {
        headers = ['S.No', 'Reviewer', 'Pending Reviews', 'Completed Reviews', 'Avg Score Given'];
        const reviewers = allUsers.filter(u => u.role === 'reviewer' || u.role === 'hr_admin');
        data = reviewers.map((r, index) => {
          const reviewerEvals = filteredEvals.filter(e => e.reviewerId === r.uid);
          const pending = filteredSubs.filter(s => {
            const assign = assigns.find(a => a.id === s.assignmentId);
            return assign?.reviewerId === r.uid && s.status === 'submitted';
          }).length;
 
          const avgScore = reviewerEvals.length > 0
            ? (reviewerEvals.reduce((sum, e) => sum + e.finalScore, 0) / reviewerEvals.length).toFixed(1)
            : '0';
 
          return [
            index + 1,
            r.displayName,
            pending,
            reviewerEvals.length,
            avgScore
          ];
        });
      }

      setPreviewData({ title: reportType, headers, rows: data });
      await firestoreService.logActivity('Viewed Report', 'Reports', { reportType }, currentUser?.uid, currentUser?.email);
    } catch (error) {
      console.error('View failed:', error);
      toast.error('Failed to load report preview.');
    } finally {
      setExporting(false);
    }
  };

  const fetchIndividualReportData = async (submissionId: string) => {
    if (!submissionId) {
      throw new Error('Invalid submission ID provided.');
    }
    console.log('Fetching data for submission:', submissionId);
    const submission = await firestoreService.getDocument<Submission>('submissions', submissionId);
    if (!submission) {
      throw new Error('Submission not found.');
    }

    const evaluations = await firestoreService.getCollection<Evaluation>('reviews', [
      where('submissionId', '==', submissionId)
    ]);

    const evaluation = evaluations[0];
    if (!evaluation) {
      throw new Error('Evaluation report not found for this submission.');
    }

    const [user, assignment] = await Promise.all([
      submission.employeeId ? firestoreService.getDocument<UserType>('users', submission.employeeId) : Promise.resolve(null),
      submission.assignmentId ? firestoreService.getDocument<Assignment>('assignments', submission.assignmentId) : Promise.resolve(null)
    ]);

    const templateId = submission.templateId || assignment?.templateId;
    if (!templateId) {
      console.error('Missing template ID. Submission:', submission, 'Assignment:', assignment);
      throw new Error('Template ID not found in submission or assignment.');
    }

    const template = await firestoreService.getDocument<Template>('templates', templateId);
    if (!template) {
      throw new Error('Assessment template not found.');
    }

    const reviewer = await firestoreService.getDocument<UserType>('users', evaluation.reviewerId);
    const dept = user?.departmentId ? await firestoreService.getDocument<Department>('departments', user.departmentId) : null;

    return { submission, evaluation, user, assignment, template, reviewer, dept };
  };

  const viewIndividualReport = async (submissionId: string) => {
    setExporting(true);
    try {
      const data = await fetchIndividualReportData(submissionId);
      setSelectedIndividualReport(data);

      try {
        const [logs, allUsers, tmplCfg] = await Promise.all([
          firestoreService.getCollection<AuditLog>('auditLogs'),
          users.length > 0 ? Promise.resolve(users) : firestoreService.getCollection<UserType>('users'),
          trainingRegisterService.getTemplateConfig().catch(() => null)
        ]);
        const related = logs
          .filter(l => matchesSubmissionOrAssignmentLog(l, submissionId, data.assignment?.id))
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setIndividualAuditLogs(related);
        setIndividualLifecycleSummary(
          buildEvaluationReportLifecycle({
            submission: data.submission,
            assignment: data.assignment,
            evaluation: data.evaluation,
            template: data.template,
            users: allUsers,
            departments,
            logs: related,
            templateConfig: tmplCfg
          })
        );
      } catch {
        setIndividualAuditLogs([]);
        setIndividualLifecycleSummary(null);
      }

      await firestoreService.logActivity(
        'Viewed Evaluation Report',
        'Reports',
        { submissionId, templateName: data.template?.name },
        currentUser?.uid,
        currentUser?.email,
        {
          entityType: 'assessment_report',
          entityId: submissionId,
          entityTitle: `${data.user?.displayName || 'Employee'} - ${data.template?.name || 'Assessment'}`
        }
      );
    } catch (error: any) {
      console.error('Evaluation report view failed:', error);
      toast.error(error.message || 'Failed to load evaluation report.');
    } finally {
      setExporting(false);
    }
  };

  const downloadIndividualReport = async (submissionId: string, withFinalAuditReport = false) => {
    setExporting(true);
    try {
      const { submission, evaluation, user, assignment, template, reviewer, dept } = await fetchIndividualReportData(submissionId);

      const doc = new jsPDF();
      const primaryColor = branding.primaryColor || '#0f172a';

      // Render consistent branding header preserving logo aspect ratio and typography (without AssessPro)
      const { nextY } = await drawPdfBrandingHeader(doc, branding, {
        margin: 14,
        topY: 10,
        rightHeaderText: 'Confidential - Evaluation Report',
        showDivider: true,
        hideAppName: true
      });

      // Header
      doc.setFontSize(16);
      doc.setTextColor(primaryColor);
      doc.text('Evaluation Report', 14, nextY + 3);

      doc.setFontSize(9);
      doc.setTextColor(100);
      doc.text(`Generated on: ${formatDateTime(new Date())}`, 14, nextY + 9);

      // Employee Info
      doc.setDrawColor(220);
      doc.line(14, nextY + 13, 196, nextY + 13);

      const infoHeaderY = nextY + 20;
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(`Employee Information`, 14, infoHeaderY);
      doc.text(`SOP Information`, 110, infoHeaderY);

      const infoStartY = infoHeaderY + 7;
      doc.setFontSize(9.5);
      doc.setTextColor(30, 41, 59);
      doc.text(`Name: ${user?.displayName || 'N/A'}`, 14, infoStartY);
      doc.text(`Employee ID: ${user?.employeeId || 'N/A'}`, 14, infoStartY + 6);
      doc.text(`Email: ${user?.email || 'N/A'}`, 14, infoStartY + 12);
      doc.text(`Department: ${dept?.name || 'N/A'}`, 14, infoStartY + 18);
      doc.text(`Designation: ${user?.designation || 'N/A'}`, 14, infoStartY + 24);

      // Assessment Info
      const trainerName = reviewer?.displayName === 'System Admin' ? (user?.displayName || 'Super Admin') : (reviewer?.displayName || 'N/A');
      doc.text(`SOP Name: ${template?.name || 'N/A'}`, 110, infoStartY);
      doc.text(`SOP Version: ${formatQuestionnaireVersion(template?.version) || '—'}`, 110, infoStartY + 6);
      doc.text(`Trainer Name: ${trainerName}`, 110, infoStartY + 12);
      doc.text(`Submitted At: ${formatDateTime(submission.submittedAt)}`, 110, infoStartY + 18);
      doc.text(`Duration: ${Math.floor(submission.durationTaken / 60)}m ${submission.durationTaken % 60}s`, 110, infoStartY + 24);

      // Assessment Description
      let currentY = infoStartY + 34;
      if (template?.description) {
        doc.setDrawColor(230);
        doc.line(14, currentY - 2, 196, currentY - 2);
        
        doc.setFontSize(10);
        doc.setTextColor(primaryColor);
        doc.text('SOP Overview', 14, currentY + 5);
        
        doc.setFontSize(8);
        doc.setTextColor(80);
        
        const descY = currentY + 10;
        const splitDesc = doc.splitTextToSize(`Template: ${template.description}`, 182);
        doc.text(splitDesc, 14, descY);
        currentY = descY + (splitDesc.length * 4) + 7;
      }

      // Summary
      doc.setFillColor(245, 247, 250);
      doc.rect(14, currentY, 182, 30, 'F');
      
      doc.setFontSize(14);
      doc.setTextColor(primaryColor);
      doc.text('Evaluation Summary', 20, currentY + 10);
      
      doc.setFontSize(12);
      doc.setTextColor(evaluation.result === 'pass' ? '#10b981' : '#ef4444');
      doc.text(`Result: ${evaluation.result.toUpperCase()}`, 20, currentY + 20);
      
      doc.setTextColor(0);
      doc.text(`Final Score: ${evaluation.finalScore.toFixed(1)}%`, 110, currentY + 20);

      // Detailed Marks
      doc.setFontSize(12);
      doc.text('Detailed SOP Results', 14, currentY + 40);

      const formatAnswer = (answer: any) => {
        if (answer === undefined || answer === null) return '-';
        if (typeof answer === 'string') return answer;
        if (Array.isArray(answer)) return answer.join(', ');
        if (typeof answer === 'object' && answer.name) return `File: ${answer.name}`;
        return String(answer);
      };

      const tableData = template?.questions.map((q, index) => {
        const score = (evaluation.questionScores || {})[q.id] || 0;
        const comment = (evaluation.questionComments || {})[q.id] || '-';
        const status = score > 0 ? 'Correct' : 'Wrong';
        const answer = submission.answers[q.id];
        
        return [
          index + 1,
          q.text,
          formatAnswer(answer),
          status,
          comment
        ];
      }) || [];

      autoTable(doc, {
        startY: currentY + 45,
        margin: { left: 14, right: 14 },
        head: [['#', 'Question', 'Employee Answer', 'Result', 'Comments']],
        body: tableData,
        theme: 'grid',
        styles: {
          fontSize: 8.5,
          cellPadding: 3,
          overflow: 'linebreak',
          valign: 'top'
        },
        headStyles: { fillColor: primaryColor, valign: 'middle' },
        columnStyles: {
          0: { cellWidth: 10, halign: 'center' },
          1: { cellWidth: 56 },
          2: { cellWidth: 48 },
          3: { cellWidth: 24, halign: 'center' },
          4: { cellWidth: 44 }
        }
      });

      const finalY = (doc as any).lastAutoTable.finalY + 10;

      // Reviewer Comments
      const reviewerDisplay = reviewer?.displayName === 'System Admin' ? (user?.displayName || 'Super Admin') : (reviewer?.displayName || 'Unknown');
      const commentText = `Overall Comments: ${evaluation.overallComments || 'None'}`;
      const splitComment = doc.splitTextToSize(commentText, 182);
      const commentBlockHeight = Math.max(8, splitComment.length * 5);

      if (finalY + commentBlockHeight + 45 < 275) {
        doc.setFontSize(12);
        doc.text('Reviewer Feedback', 14, finalY);
        doc.setFontSize(10);
        doc.text(splitComment, 14, finalY + 8);
        const reviewerY = finalY + 8 + commentBlockHeight + 2;
        doc.text(`Reviewer: ${reviewerDisplay}`, 14, reviewerY);

        // Digital Signatures
        const sigY = reviewerY + 26;

        // Employee Signature
        doc.setDrawColor(200);
        doc.line(14, sigY, 90, sigY);
        doc.setFontSize(10);
        doc.setTextColor(primaryColor);
        doc.setFont('helvetica', 'italic');
        doc.text(user?.displayName || 'N/A', 14, sigY - 2);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100);
        doc.setFontSize(8);
        doc.text('Employee Digital Signature', 14, sigY + 5);
        doc.text(`Date & Time: ${formatSignatureDate(submission.submittedAt)}`, 14, sigY + 10);

        // Reviewer Signature
        doc.line(120, sigY, 196, sigY);
        doc.setTextColor(primaryColor);
        doc.setFont('helvetica', 'italic');
        doc.text(reviewerDisplay, 120, sigY - 2);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100);
        doc.setFontSize(8);
        doc.text('Reviewer Digital Signature', 120, sigY + 5);
        doc.text(`Date & Time: ${formatSignatureDate(evaluation.reviewedAt)}`, 120, sigY + 10);
      } else {
        doc.addPage();
        doc.setFontSize(12);
        doc.text('Reviewer Feedback', 14, 20);
        doc.setFontSize(10);
        doc.text(splitComment, 14, 28);
        const reviewerY = 28 + commentBlockHeight + 2;
        doc.text(`Reviewer: ${reviewerDisplay}`, 14, reviewerY);

        // Digital Signatures on new page
        const sigY = reviewerY + 26;
        // Employee Signature
        doc.setDrawColor(200);
        doc.line(14, sigY, 90, sigY);
        doc.setFontSize(10);
        doc.setTextColor(primaryColor);
        doc.setFont('helvetica', 'italic');
        doc.text(user?.displayName || 'N/A', 14, sigY - 2);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100);
        doc.setFontSize(8);
        doc.text('Employee Digital Signature', 14, sigY + 5);
        doc.text(`Date & Time: ${formatSignatureDate(submission.submittedAt)}`, 14, sigY + 10);

        // Reviewer Signature
        doc.line(120, sigY, 196, sigY);
        doc.setTextColor(primaryColor);
        doc.setFont('helvetica', 'italic');
        doc.text(reviewerDisplay, 120, sigY - 2);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100);
        doc.setFontSize(8);
        doc.text('Reviewer Digital Signature', 120, sigY + 5);
        doc.text(`Date & Time: ${formatSignatureDate(evaluation.reviewedAt)}`, 120, sigY + 10);
      }

      const userName = (user?.displayName || 'Unknown').replace(/\s+/g, '_');
      const templateName = (template?.name || 'Assessment').replace(/\s+/g, '_');

      if (withFinalAuditReport) {
        let lifecycleSummary: LifecycleReportSummary | null =
          selectedIndividualReport?.submission?.id === submissionId && individualLifecycleSummary
            ? individualLifecycleSummary
            : null;
        if (!lifecycleSummary) {
          const [allLogs, allUsers, tmplCfg] = await Promise.all([
            firestoreService.getCollection<AuditLog>('auditLogs').catch(() => [] as AuditLog[]),
            users.length > 0 ? Promise.resolve(users) : firestoreService.getCollection<UserType>('users'),
            trainingRegisterService.getTemplateConfig().catch(() => null)
          ]);
          const related = allLogs.filter(l =>
            matchesSubmissionOrAssignmentLog(l, submissionId, assignment?.id)
          );
          lifecycleSummary = buildEvaluationReportLifecycle({
            submission,
            assignment,
            evaluation,
            template,
            users: allUsers,
            departments,
            logs: related,
            templateConfig: tmplCfg
          });
        }
        await appendFinalAuditReportPagesToDoc(doc, lifecycleSummary, branding, {
          startOnNewPage: true
        });
        doc.save(`Report_${userName}_${templateName}_With_Final_Audit_Report.pdf`);
        toast.success('Document with Final Audit Report downloaded');
      } else {
        doc.save(`Report_${userName}_${templateName}.pdf`);
        toast.success('Evaluation Report PDF downloaded');
      }

      await firestoreService.logActivity(
        withFinalAuditReport ? 'Downloaded Evaluation Report with Final Audit Report' : 'Downloaded Evaluation Report',
        'Reports',
        { submissionId, templateName: template?.name, withFinalAuditReport },
        currentUser?.uid,
        currentUser?.email,
        {
          entityType: 'assessment_report',
          entityId: submissionId,
          entityTitle: `${user?.displayName || 'Employee'} - ${template?.name || 'Assessment'}`
        }
      );

    } catch (error: any) {
      console.error('Evaluation report download failed:', error);
      toast.error(error.message || 'Failed to download evaluation report.');
    } finally {
      setExporting(false);
    }
  };

  const buildLifecycleForAuditLog = (log: EnrichedAuditLog): LifecycleReportSummary | null => {
    const subId =
      log.details?.submissionId ||
      (log.resolvedEntityType === 'assessment_report' ? log.entityId : undefined);
    const assignId =
      log.details?.assignmentId ||
      (log.resolvedEntityType === 'assignment' ? log.entityId : undefined);
    const regId =
      log.details?.registerId ||
      (log.resolvedEntityType === 'training_register' ? log.entityId : undefined);
    const tmplId =
      log.details?.templateId ||
      (log.resolvedEntityType === 'template' ? log.entityId : undefined);

    if (regId) {
      const reg = auditRegisters.find(r => r.id === regId);
      if (reg) {
        return buildTrainingRegisterLifecycle({
          register: reg,
          users: auditUsers,
          logs: auditLogs,
          templateConfig: auditTemplateConfig
        });
      }
    }

    if (subId || assignId) {
      const sub = subId
        ? auditSubmissions.find(s => s.id === subId) || null
        : auditSubmissions.find(s => s.assignmentId === assignId) || null;
      const assign = assignId
        ? auditAssignments.find(a => a.id === assignId) || null
        : sub?.assignmentId
        ? auditAssignments.find(a => a.id === sub.assignmentId) || null
        : null;
      if (sub || assign) {
        const ev = sub ? auditEvaluations.find(e => e.submissionId === sub.id) || null : null;
        const tmpl = auditTemplates.find(t => t.id === (sub?.templateId || assign?.templateId)) || null;
        return buildEvaluationReportLifecycle({
          submission: sub,
          assignment: assign,
          evaluation: ev,
          template: tmpl,
          users: auditUsers,
          departments: auditDepartments,
          logs: auditLogs,
          templateConfig: auditTemplateConfig
        });
      }
    }

    if (tmplId) {
      const tmpl = auditTemplates.find(t => t.id === tmplId);
      if (tmpl) {
        return buildTemplateLifecycle({
          template: tmpl,
          users: auditUsers,
          logs: auditLogs
        });
      }
    }

    if (log.entityId) {
      return buildGenericEntityLifecycle({
        entityType: log.resolvedEntityType,
        entityId: log.entityId,
        entityTitle: log.entityTitle || log.entityId,
        logs: auditLogs,
        users: auditUsers,
        context: {
          submissions: auditSubmissions,
          assignments: auditAssignments,
          evaluations: auditEvaluations,
          registers: auditRegisters,
          templates: auditTemplates,
          departments: auditDepartments,
          templateConfig: auditTemplateConfig
        }
      });
    }

    return null;
  };

  const handleDownloadAuditLogPdf = async (log: EnrichedAuditLog, preferFullLifecycle = true) => {
    setExportingAuditPdf(true);
    try {
      const summary = preferFullLifecycle ? buildLifecycleForAuditLog(log) : null;
      if (summary) {
        await generateFinalAuditReportPdf(summary, branding);
      } else {
        await generateSingleActivityAuditReportPdf(log, branding);
      }
      toast.success('Final Audit Report PDF downloaded');
    } catch (err) {
      console.error('Failed to download Final Audit Report PDF:', err);
      toast.error('Failed to download Final Audit Report PDF.');
    } finally {
      setExportingAuditPdf(false);
    }
  };

  const buildRowAuditSummary = async (params: {
    submissionId?: string;
    assignmentId?: string;
    templateId?: string;
    employeeUid?: string;
  }): Promise<LifecycleReportSummary | null> => {
    const [allSubs, allAssigns, allEvals, allTemps, allUsers, allDepts, allLogs, tmplCfg] = await Promise.all([
      firestoreService.getCollection<Submission>('submissions'),
      firestoreService.getCollection<Assignment>('assignments'),
      firestoreService.getCollection<Evaluation>('reviews'),
      firestoreService.getCollection<Template>('templates'),
      users.length > 0 ? Promise.resolve(users) : firestoreService.getCollection<UserType>('users'),
      departments.length > 0 ? Promise.resolve(departments) : firestoreService.getCollection<Department>('departments'),
      firestoreService.getCollection<AuditLog>('auditLogs'),
      trainingRegisterService.getTemplateConfig().catch(() => null)
    ]);

    const submission = params.submissionId
      ? allSubs.find(s => s.id === params.submissionId) || null
      : params.assignmentId
      ? allSubs.find(s => s.assignmentId === params.assignmentId && (!params.employeeUid || s.employeeId === params.employeeUid)) || null
      : null;
    const assignment = params.assignmentId
      ? allAssigns.find(a => a.id === params.assignmentId) || null
      : submission?.assignmentId
      ? allAssigns.find(a => a.id === submission.assignmentId) || null
      : null;
    const evaluation = submission
      ? allEvals.find(e => e.submissionId === submission.id) || null
      : null;
    const templateId = submission?.templateId || assignment?.templateId || params.templateId;
    const template = templateId ? allTemps.find(t => t.id === templateId) || null : null;

    if (submission || assignment) {
      return buildEvaluationReportLifecycle({
        submission,
        assignment,
        evaluation,
        template,
        users: allUsers,
        departments: allDepts,
        logs: allLogs,
        templateConfig: tmplCfg
      });
    }
    if (template) {
      return buildTemplateLifecycle({ template, users: allUsers, logs: allLogs });
    }
    return null;
  };

  const openRowAuditReport = async (params: {
    submissionId?: string;
    assignmentId?: string;
    templateId?: string;
    employeeUid?: string;
  }) => {
    setAuditModalLoading(true);
    try {
      const summary = await buildRowAuditSummary(params);
      if (!summary) {
        toast.error('No audit trail records found for this report.');
        return;
      }
      setAuditModalSummary(summary);
    } catch (err) {
      console.error('Failed to load report audit trail:', err);
      toast.error('Failed to load Final Audit Report.');
    } finally {
      setAuditModalLoading(false);
    }
  };

  const downloadRowAuditReportPdf = async (params: {
    submissionId?: string;
    assignmentId?: string;
    templateId?: string;
    employeeUid?: string;
  }) => {
    setExportingAuditPdf(true);
    try {
      const summary = await buildRowAuditSummary(params);
      if (!summary) {
        toast.error('No audit trail records found for this report.');
        return;
      }
      await generateFinalAuditReportPdf(summary, branding);
      toast.success('Final Audit Report PDF downloaded');
    } catch (err) {
      console.error('Failed to generate Final Audit Report PDF:', err);
      toast.error('Failed to generate Final Audit Report PDF.');
    } finally {
      setExportingAuditPdf(false);
    }
  };

  const fetchMatchingEnrichedAuditLogs = async (options: {
    submissionIds?: Set<string>;
    assignmentIds?: Set<string>;
    userId?: string;
    subs?: Submission[];
    assigns?: Assignment[];
    evals?: Evaluation[];
    temps?: Template[];
    allUsers?: UserType[];
    depts?: Department[];
  }): Promise<EnrichedAuditLog[]> => {
    const [rawLogs, fetchedUsers, fetchedDepts, fetchedSubs, fetchedAssigns, fetchedEvals, fetchedTemps, fetchedRegs, tmplCfg] =
      await Promise.all([
        firestoreService.getCollection<AuditLog>('auditLogs').catch(() => [] as AuditLog[]),
        options.allUsers ? Promise.resolve(options.allUsers) : firestoreService.getCollection<UserType>('users'),
        options.depts ? Promise.resolve(options.depts) : firestoreService.getCollection<Department>('departments'),
        options.subs ? Promise.resolve(options.subs) : firestoreService.getCollection<Submission>('submissions'),
        options.assigns ? Promise.resolve(options.assigns) : firestoreService.getCollection<Assignment>('assignments'),
        options.evals ? Promise.resolve(options.evals) : firestoreService.getCollection<Evaluation>('reviews'),
        options.temps ? Promise.resolve(options.temps) : firestoreService.getCollection<Template>('templates'),
        firestoreService.getCollection<TrainingRegister>('training_registers').catch(() => [] as TrainingRegister[]),
        trainingRegisterService.getTemplateConfig().catch(() => null)
      ]);

    const enriched = rawLogs.map((l) =>
      enrichAuditLogEntry(l, fetchedUsers, {
        submissions: fetchedSubs,
        assignments: fetchedAssigns,
        evaluations: fetchedEvals,
        registers: fetchedRegs,
        templates: fetchedTemps,
        departments: fetchedDepts,
        templateConfig: tmplCfg
      })
    );

    const hasIdScope = Boolean((options.submissionIds && options.submissionIds.size > 0) || (options.assignmentIds && options.assignmentIds.size > 0));
    const filtered = enriched.filter((log) => {
      if (hasIdScope) {
        const subId = log.details?.submissionId || (log.resolvedEntityType === 'assessment_report' ? log.entityId : undefined);
        const assignId = log.details?.assignmentId || (log.resolvedEntityType === 'assignment' ? log.entityId : undefined);
        if (subId && options.submissionIds?.has(subId)) return true;
        if (assignId && options.assignmentIds?.has(assignId)) return true;
        if (Array.isArray(log.details?.assignmentIds) && log.details.assignmentIds.some((id: string) => options.assignmentIds?.has(id))) {
          return true;
        }
        return false;
      }
      if (options.userId && options.userId !== 'all') {
        return log.userId === options.userId || log.actor.uid === options.userId;
      }
      return log.resolvedEntityType === 'assessment_report' || log.resolvedEntityType === 'assignment';
    });

    return filtered;
  };

  const handleDownloadCustomAuditPdf = async (reportType: string) => {
    setExportingAuditPdf(true);
    try {
      const [subs, evals, allUsers, depts, temps, assigns] = await Promise.all([
        firestoreService.getCollection<Submission>('submissions'),
        firestoreService.getCollection<Evaluation>('reviews'),
        firestoreService.getCollection<UserType>('users'),
        firestoreService.getCollection<Department>('departments'),
        firestoreService.getCollection<Template>('templates'),
        firestoreService.getCollection<Assignment>('assignments')
      ]);
      const { filteredSubs } = applyFilters(subs, evals, allUsers, assigns);
      const submissionIds = new Set(filteredSubs.map((s) => s.id));
      const assignmentIds = new Set(filteredSubs.map((s) => s.assignmentId).filter(Boolean) as string[]);
      const relatedLogs = await fetchMatchingEnrichedAuditLogs({
        submissionIds,
        assignmentIds,
        userId: filters.userId,
        subs,
        assigns,
        evals,
        temps,
        allUsers,
        depts
      });
      await generateAuditLogsListPdf(relatedLogs, `${reportType} — Final Audit Report`, branding, {
        filenamePrefix: `${reportType.toLowerCase().replace(/\s+/g, '_')}_final_audit_report`,
        status: `${relatedLogs.length} Audited Event${relatedLogs.length === 1 ? '' : 's'}`
      });
      toast.success('Final Audit Report PDF downloaded');
    } catch (err) {
      console.error('Failed to download Final Audit Report PDF:', err);
      toast.error('Failed to generate Final Audit Report PDF.');
    } finally {
      setExportingAuditPdf(false);
    }
  };

  const handleDownloadSummaryAuditPdf = async () => {
    if (!summaryReportData) {
      toast.error('Please search and view report first.');
      return;
    }
    setExportingAuditPdf(true);
    try {
      const submissionIds = new Set(summaryReportData.items.map((i) => i.submissionId).filter(Boolean) as string[]);
      const assignmentIds = new Set(summaryReportData.items.map((i) => i.assignmentId).filter(Boolean) as string[]);
      const relatedLogs = await fetchMatchingEnrichedAuditLogs({
        submissionIds,
        assignmentIds,
        userId: summaryUserId
      });
      await generateAuditLogsListPdf(
        relatedLogs,
        `User Assessment Summary (${summaryReportData.userName}) — Final Audit Report`,
        branding,
        {
          filenamePrefix: `summary_final_audit_report_${summaryReportData.userName.replace(/\s+/g, '_')}`,
          status: `${relatedLogs.length} Audited Event${relatedLogs.length === 1 ? '' : 's'}`
        }
      );
      toast.success('Final Audit Report PDF downloaded');
    } catch (err) {
      console.error('Failed to generate Summary Final Audit Report PDF:', err);
      toast.error('Failed to generate Final Audit Report PDF.');
    } finally {
      setExportingAuditPdf(false);
    }
  };

  const handleExport = async (reportType: string, format: 'pdf' | 'excel', withFinalAuditReport = false) => {
    setExporting(true);
    try {
      const [subs, evals, allUsers, depts, temps, assigns] = await Promise.all([
        firestoreService.getCollection<Submission>('submissions'),
        firestoreService.getCollection<Evaluation>('reviews'),
        firestoreService.getCollection<UserType>('users'),
        firestoreService.getCollection<Department>('departments'),
        firestoreService.getCollection<Template>('templates'),
        firestoreService.getCollection<Assignment>('assignments')
      ]);

      let { filteredSubs, filteredEvals } = applyFilters(subs, evals, allUsers, assigns);

      // Sort by date descending (Date-wise)
      filteredSubs.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

      let data: any[] = [];
      let headers: string[] = [];
      let filename = `${reportType.toLowerCase().replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}`;

      if (reportType === 'Employee Report' || reportType === 'Custom Report') {
        headers = ['S.No', 'Employee ID', 'Employee Name', 'Department', 'Assessment', 'Submitted At', 'Reviewed On', 'Score', 'Result', 'Reviewer'];
        data = filteredSubs.map((s, index) => {
          const user = allUsers.find(u => u.uid === s.employeeId);
          const dept = depts.find(d => d.id === user?.departmentId);
          const evalData = filteredEvals.find(e => e.submissionId === s.id);
          const assign = assigns.find(a => a.id === s.assignmentId);
          const template = temps.find(t => t.id === (s.templateId || assign?.templateId));
          const reviewer = allUsers.find(u => u.uid === evalData?.reviewerId);
          
          return [
            index + 1,
            user?.employeeId || 'N/A',
            user?.displayName || 'Unknown',
            dept?.name || 'N/A',
            template?.name || 'Unknown',
            formatDate(s.submittedAt),
            evalData ? formatDate(evalData.reviewedAt) : '-',
            evalData ? evalData.finalScore.toFixed(1) : '-',
            evalData?.result || 'Pending',
            reviewer?.displayName === 'System Admin' ? (user?.displayName || 'Super Admin') : (reviewer?.displayName || '-')
          ];
        });
      } else if (reportType === 'Department Report') {
        headers = ['S.No', 'Department', 'Total Assessments', 'Completed', 'Pass Rate (%)', 'Avg Score'];
        data = depts.map((d, index) => {
          const deptUsers = allUsers.filter(u => u.departmentId === d.id).map(u => u.uid);
          const deptSubs = filteredSubs.filter(s => deptUsers.includes(s.employeeId));
          const deptEvals = filteredEvals.filter(e => deptSubs.some(s => s.id === e.submissionId));
          
          const total = deptSubs.length;
          const completed = deptSubs.filter(s => s.status === 'completed').length;
          const passes = deptEvals.filter(e => e.result === 'pass').length;
          const avgScore = deptEvals.length > 0 
            ? (deptEvals.reduce((sum, e) => sum + e.finalScore, 0) / deptEvals.length).toFixed(1)
            : '0';
          
          return [
            index + 1,
            d.name,
            total,
            completed,
            total > 0 ? ((passes / total) * 100).toFixed(1) : '0',
            avgScore
          ];
        });
      } else if (reportType === 'Assessment Report') {
        headers = ['S.No', 'Assessment Name', 'Trainer Name', 'Difficulty', 'Total Attempts', 'Avg Score', 'Pass Rate (%)'];
        data = temps.map((t, index) => {
          const templateAssigns = assigns.filter(a => a.templateId === t.id).map(a => a.id);
          const templateSubs = filteredSubs.filter(s => templateAssigns.includes(s.assignmentId));
          const templateEvals = filteredEvals.filter(e => templateSubs.some(s => s.id === e.submissionId));
          
          const total = templateSubs.length;
          const passes = templateEvals.filter(e => e.result === 'pass').length;
          const avgScore = templateEvals.length > 0 
            ? (templateEvals.reduce((sum, e) => sum + e.finalScore, 0) / templateEvals.length).toFixed(1)
            : '0';
 
          const reviewerId = templateEvals[0]?.reviewerId || (assigns.find(a => a.templateId === t.id)?.reviewerId);
          const reviewer = allUsers.find(u => u.uid === reviewerId);
          const trainerName = reviewer?.displayName || 'N/A';
 
          return [
            index + 1,
            t.name,
            trainerName,
            t.difficulty,
            total,
            avgScore,
            total > 0 ? ((passes / total) * 100).toFixed(1) : '0'
          ];
        });
      } else {
        // Fallback for Reviewer Report
        headers = ['S.No', 'Reviewer', 'Pending Reviews', 'Completed Reviews', 'Avg Score Given'];
        const reviewers = allUsers.filter(u => u.role === 'reviewer' || u.role === 'hr_admin');
        data = reviewers.map((r, index) => {
          const reviewerEvals = filteredEvals.filter(e => e.reviewerId === r.uid);
          const pending = filteredSubs.filter(s => {
            const assign = assigns.find(a => a.id === s.assignmentId);
            return assign?.reviewerId === r.uid && s.status === 'submitted';
          }).length;
 
          const avgScore = reviewerEvals.length > 0
            ? (reviewerEvals.reduce((sum, e) => sum + e.finalScore, 0) / reviewerEvals.length).toFixed(1)
            : '0';
 
          return [
            index + 1,
            r.displayName,
            pending,
            reviewerEvals.length,
            avgScore
          ];
        });
      }

      if (format === 'excel') {
        const wsData = [
          [reportCompanyName],
          [reportType],
          [`Generated on: ${formatDateTime(new Date())}`],
          [],
          headers,
          ...data
        ];
        const ws = XLSX.utils.aoa_to_sheet(wsData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Report');
        XLSX.writeFile(wb, `${filename}.xlsx`);
      } else {
        const doc = new jsPDF();
        
        // Add consistent Branding preserving aspect ratio (without AssessPro)
        const { nextY } = await drawPdfBrandingHeader(doc, branding, {
          margin: 14,
          topY: 10,
          rightHeaderText: 'Summary Report',
          showDivider: true,
          hideAppName: true
        });

        doc.setFontSize(13);
        doc.setTextColor(branding.primaryColor || '#0f172a');
        doc.text(reportType, 14, nextY + 3);

        doc.setFontSize(8.5);
        doc.setTextColor(120);
        doc.text(`Generated on: ${formatDateTime(new Date())}`, 14, nextY + 8);

        autoTable(doc, {
          head: [headers],
          body: data,
          startY: nextY + 12,
          margin: { left: 14, right: 14 },
          theme: 'grid',
          styles: { fontSize: 8, overflow: 'linebreak', valign: 'top' }
        });

        if (withFinalAuditReport) {
          const submissionIds = new Set(filteredSubs.map((s) => s.id));
          const assignmentIds = new Set(filteredSubs.map((s) => s.assignmentId).filter(Boolean) as string[]);
          const relatedLogs = await fetchMatchingEnrichedAuditLogs({
            submissionIds,
            assignmentIds,
            userId: filters.userId,
            subs,
            assigns,
            evals,
            temps,
            allUsers,
            depts
          });
          await appendAuditLogsReportPagesToDoc(doc, relatedLogs, `${reportType} — Final Audit Report`, branding, {
            startOnNewPage: true,
            status: `${relatedLogs.length} Audited Event${relatedLogs.length === 1 ? '' : 's'}`
          });
          doc.save(`${filename}_with_final_audit_report.pdf`);
          toast.success('Document with Final Audit Report downloaded');
        } else {
          doc.save(`${filename}.pdf`);
          toast.success(`${reportType} PDF downloaded`);
        }
      }
      await firestoreService.logActivity(
        withFinalAuditReport ? 'Exported Report with Final Audit Report' : 'Exported Report',
        'Reports',
        { reportType, format, withFinalAuditReport },
        currentUser?.uid,
        currentUser?.email
      );
    } catch (error) {
      console.error('Export failed:', error);
      toast.error('Failed to generate report. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const handleGenerateSummaryReport = async (
    overrideUsers?: UserType[],
    overrideDepts?: Department[],
    overrideTemps?: Template[]
  ) => {
    setSummaryLoading(true);
    try {
      // Exclusively query assessment records; ignore training registers
      const [allUsers, depts, temps, assigns, subs, evals] = await Promise.all([
        overrideUsers ? Promise.resolve(overrideUsers) : firestoreService.getCollection<UserType>('users'),
        overrideDepts ? Promise.resolve(overrideDepts) : firestoreService.getCollection<Department>('departments'),
        overrideTemps ? Promise.resolve(overrideTemps) : firestoreService.getCollection<Template>('templates'),
        firestoreService.getCollection<Assignment>('assignments'),
        firestoreService.getCollection<Submission>('submissions'),
        firestoreService.getCollection<Evaluation>('reviews')
      ]);

      const selectedUser = summaryUserId !== 'all' ? allUsers.find(u => u.uid === summaryUserId) : null;
      const targetUsers = selectedUser ? [selectedUser] : allUsers.filter(u => u.status === 'active' || !u.status);
      const userDept = depts.find(d => d.id === selectedUser?.departmentId);

      // Date filtering calculation
      let filterStartDate: Date | null = null;
      let filterEndDate: Date | null = null;
      const now = new Date();

      if (summaryDateRange === '30') {
        filterStartDate = new Date();
        filterStartDate.setDate(now.getDate() - 30);
      } else if (summaryDateRange === '90') {
        filterStartDate = new Date();
        filterStartDate.setDate(now.getDate() - 90);
      } else if (summaryDateRange === '365') {
        filterStartDate = new Date();
        filterStartDate.setDate(now.getDate() - 365);
      } else if (summaryDateRange === 'custom' && summaryStartDate && summaryEndDate) {
        filterStartDate = new Date(summaryStartDate);
        filterEndDate = new Date(summaryEndDate);
        filterEndDate.setHours(23, 59, 59, 999);
      }

      const isDateInRange = (dateStr?: string) => {
        if (!dateStr || !filterStartDate) return true;
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return true;
        if (filterStartDate && d < filterStartDate) return false;
        if (filterEndDate && d > filterEndDate) return false;
        return true;
      };

      let items: Array<{
        sNo: number;
        title: string;
        type: string;
        assignedDate: string;
        completedDate: string;
        score: string;
        status: 'Pass' | 'Fail' | 'Pending Review' | 'In Progress' | 'Not Started';
        reviewer: string;
        employeeName?: string;
        submissionId?: string;
        assignmentId?: string;
        templateId?: string;
        employeeUid?: string;
      }> = [];

      let totalAssigned = 0;
      let totalCompleted = 0;
      let totalPass = 0;
      let totalFail = 0;
      let totalPending = 0;

      for (const u of targetUsers) {
        // Exclusively process Assessment Assignments for this employee
        const userAssigns = assigns.filter(a => {
          if (a.type === 'individual' && a.targetIds?.includes(u.uid)) return true;
          if (a.type === 'department' && u.departmentId && a.targetIds?.includes(u.departmentId)) return true;
          if (a.targetIds?.includes(u.uid)) return true;
          return false;
        });

        for (const assign of userAssigns) {
          if (!isDateInRange(assign.createdAt || assign.startDate)) continue;

          totalAssigned++;
          const template = temps.find(t => t.id === assign.templateId);
          const reviewer = allUsers.find(ru => ru.uid === assign.reviewerId);
          const userSub = subs.find(s => s.assignmentId === assign.id && s.employeeId === u.uid);
          const evaluation = userSub ? evals.find(e => e.submissionId === userSub.id) : null;

          let status: 'Pass' | 'Fail' | 'Pending Review' | 'In Progress' | 'Not Started' = 'Not Started';
          let scoreStr = '-';
          let completedDateStr = '-';

          if (evaluation) {
            if (evaluation.result === 'pass') {
              status = 'Pass';
              totalPass++;
              totalCompleted++;
            } else {
              status = 'Fail';
              totalFail++;
              totalCompleted++;
            }
            scoreStr = `${evaluation.finalScore !== undefined ? evaluation.finalScore.toFixed(1) : 0}%`;
            completedDateStr = formatDate(evaluation.reviewedAt || userSub?.submittedAt);
          } else if (userSub) {
            if (userSub.status === 'submitted' || userSub.status === 'under_review') {
              status = 'Pending Review';
              totalPending++;
              completedDateStr = formatDate(userSub.submittedAt);
            } else if (userSub.status === 'in_progress') {
              status = 'In Progress';
              totalPending++;
            } else {
              status = 'Not Started';
              totalPending++;
            }
          } else {
            status = 'Not Started';
            totalPending++;
          }

          items.push({
            sNo: items.length + 1,
            title: template?.name || 'Assessment Test',
            type: 'Assessment Test',
            assignedDate: formatDate(assign.createdAt || assign.startDate),
            completedDate: completedDateStr,
            score: scoreStr,
            status,
            reviewer: reviewer?.displayName || 'Assigned Reviewer',
            employeeName: u.displayName,
            submissionId: userSub?.id,
            assignmentId: assign.id,
            templateId: assign.templateId,
            employeeUid: u.uid
          });
        }
      }

      const passRate = totalCompleted > 0 ? ((totalPass / totalCompleted) * 100).toFixed(1) : '0';

      setSummaryReportData({
        userName: selectedUser ? selectedUser.displayName : 'All Employees (Organization-wide)',
        employeeId: selectedUser?.employeeId || (selectedUser ? 'N/A' : 'ALL'),
        email: selectedUser?.email || 'All Accounts',
        departmentName: userDept?.name || (selectedUser ? 'General' : 'All Departments'),
        totalAssigned,
        totalCompleted,
        totalPass,
        totalFail,
        totalPending,
        passRate,
        items
      });
      firestoreService.logActivity('Generated Summary Report', 'Reports', { userId: summaryUserId, dateRange: summaryDateRange }, currentUser?.uid, currentUser?.email).catch(console.error);
    } catch (err) {
      console.error('Failed to generate summary report:', err);
      toast.error('Failed to load user summary report.');
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleExportSummary = async (format: 'pdf' | 'excel', withFinalAuditReport = false) => {
    if (!summaryReportData) {
      toast.error('Please search and view report first.');
      return;
    }
    setExporting(true);
    try {
      const filename = `User_Assessment_Summary_${summaryReportData.userName.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}`;
      const headers = ['S.No', 'Assessment Title', 'Type', 'Assigned Date', 'Completed Date', 'Score', 'Result', 'Assigned Reviewer'];
      const rows = summaryReportData.items.map(item => [
        item.sNo,
        item.title,
        item.type,
        item.assignedDate,
        item.completedDate,
        item.score,
        item.status,
        item.reviewer
      ]);

      if (format === 'excel') {
        const wsData = [
          [reportCompanyName],
          ['User Assessment Performance Summary Report'],
          [`Employee: ${summaryReportData.userName} (ID: ${summaryReportData.employeeId})`],
          [`Department: ${summaryReportData.departmentName} | Email: ${summaryReportData.email}`],
          [`Generated on: ${formatDateTime(new Date())}`],
          [],
          ['METRICS SUMMARY'],
          ['Total Assessments Assigned', summaryReportData.totalAssigned],
          ['Total Assessments Completed', summaryReportData.totalCompleted],
          ['Total Passed', summaryReportData.totalPass],
          ['Total Failed', summaryReportData.totalFail],
          ['Total Pending', summaryReportData.totalPending],
          ['Pass Rate', `${summaryReportData.passRate}%`],
          [],
          headers,
          ...rows
        ];
        const ws = XLSX.utils.aoa_to_sheet(wsData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Summary');
        XLSX.writeFile(wb, `${filename}.xlsx`);
        toast.success('Summary report exported to Excel');
      } else {
        const doc = new jsPDF();
        const { nextY } = await drawPdfBrandingHeader(doc, branding, {
          margin: 14,
          topY: 10,
          rightHeaderText: 'User Assessment Summary Report',
          showDivider: true,
          hideAppName: true
        });

        doc.setFontSize(13);
        doc.setTextColor(branding.primaryColor || '#0f172a');
        doc.setFont('helvetica', 'bold');
        doc.text('User Assessment Performance Summary', 14, nextY + 3);

        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(80);
        doc.text(`Employee: ${summaryReportData.userName}  |  Emp ID: ${summaryReportData.employeeId}  |  Dept: ${summaryReportData.departmentName}`, 14, nextY + 8);
        doc.text(`Generated on: ${formatDateTime(new Date())}`, 14, nextY + 12);

        // Metric summary row table in PDF
        autoTable(doc, {
          startY: nextY + 15,
          margin: { left: 14, right: 14 },
          head: [['Total Assigned', 'Total Completed', 'Total Passed', 'Total Failed', 'Total Pending', 'Pass Rate']],
          body: [[
            summaryReportData.totalAssigned,
            summaryReportData.totalCompleted,
            summaryReportData.totalPass,
            summaryReportData.totalFail,
            summaryReportData.totalPending,
            `${summaryReportData.passRate}%`
          ]],
          theme: 'grid',
          styles: { halign: 'center', fontStyle: 'bold', fontSize: 9, overflow: 'linebreak' }
        });

        const currentY = (doc as any).lastAutoTable?.finalY || (nextY + 35);
        autoTable(doc, {
          startY: currentY + 6,
          margin: { left: 14, right: 14 },
          head: [headers],
          body: rows,
          theme: 'grid',
          styles: { fontSize: 8, overflow: 'linebreak', valign: 'top' }
        });

        if (withFinalAuditReport) {
          const submissionIds = new Set(summaryReportData.items.map((i) => i.submissionId).filter(Boolean) as string[]);
          const assignmentIds = new Set(summaryReportData.items.map((i) => i.assignmentId).filter(Boolean) as string[]);
          const relatedLogs = await fetchMatchingEnrichedAuditLogs({
            submissionIds,
            assignmentIds,
            userId: summaryUserId
          });
          await appendAuditLogsReportPagesToDoc(
            doc,
            relatedLogs,
            `User Assessment Performance Summary — ${summaryReportData.userName}`,
            branding,
            {
              startOnNewPage: true,
              status: `${relatedLogs.length} Audited Event${relatedLogs.length === 1 ? '' : 's'}`
            }
          );
          doc.save(`${filename}_With_Final_Audit_Report.pdf`);
          toast.success('Document with Final Audit Report exported');
        } else {
          doc.save(`${filename}.pdf`);
          toast.success('Summary report exported to PDF');
        }
      }
      await firestoreService.logActivity(
        withFinalAuditReport ? 'Exported Summary Report with Final Audit Report' : 'Exported Summary Report',
        'Reports',
        { format, userId: summaryUserId, withFinalAuditReport },
        currentUser?.uid,
        currentUser?.email
      );
    } catch (err) {
      console.error('Export failed:', err);
      toast.error('Failed to export summary report.');
    } finally {
      setExporting(false);
    }
  };

  const filteredUsersForSummary = users.filter(u => {
    if (!summaryUserFilterText.trim()) return true;
    const q = summaryUserFilterText.toLowerCase().trim();
    return (
      u.displayName?.toLowerCase().includes(q) ||
      u.email?.toLowerCase().includes(q) ||
      u.employeeId?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Reporting & Analytics</h1>
          <p className="text-muted-foreground mt-1">Generate and download detailed performance reports for audits and management.</p>
        </div>
        <div className="flex items-center gap-4 bg-card p-3 sm:p-4 rounded-2xl border shadow-sm shrink-0">
          <BrandLogo area="reports" size="lg" />
          <div className="text-right">
            <p className="text-sm font-bold text-primary">{reportCompanyName}</p>
            <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Official Report Portal</p>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-3 border-b pb-4">
        <button
          type="button"
          onClick={() => setActiveReportTab('summary')}
          className={cn(
            'flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm',
            activeReportTab === 'summary'
              ? 'bg-primary text-primary-foreground shadow-primary/20'
              : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <BarChart3 className="w-4 h-4" />
          <span>User Training Summary Report</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveReportTab('custom')}
          className={cn(
            'flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm',
            activeReportTab === 'custom'
              ? 'bg-primary text-primary-foreground shadow-primary/20'
              : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <Layers className="w-4 h-4" />
          <span>Custom Report Builder</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveReportTab('audit')}
          className={cn(
            'flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm',
            activeReportTab === 'audit'
              ? 'bg-primary text-primary-foreground shadow-primary/20'
              : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <History className="w-4 h-4" />
          <span>Audit Trail (Report-Wise)</span>
        </button>
      </div>

      {activeReportTab === 'summary' ? (
        <div className="space-y-6">
          {/* Controls: User selection, date filter, search button, export buttons */}
          <div className="bg-card rounded-2xl border shadow-sm p-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b">
              <div>
                <h3 className="font-bold text-lg text-foreground flex items-center gap-2">
                  <User className="w-5 h-5 text-primary" />
                  User Training Performance Summary
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Assessment records only. Search and click <strong className="text-foreground">View Report</strong> to review before selecting download format.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button 
                  onClick={() => handleGenerateSummaryReport()}
                  disabled={summaryLoading}
                  className="px-3.5 py-2 bg-muted/80 text-foreground border rounded-lg text-xs sm:text-sm font-bold hover:bg-muted transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  title="Search employee assessment records"
                >
                  <Search className="w-4 h-4 text-primary" />
                  <span>Search</span>
                </button>
                <button 
                  onClick={() => handleGenerateSummaryReport()}
                  disabled={summaryLoading}
                  className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-xs sm:text-sm font-bold hover:opacity-90 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  title="View report details"
                >
                  {summaryLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                  <span>View Report</span>
                </button>
                
                <div className="h-6 w-px bg-border hidden sm:block mx-1" />
                
                <div className="flex flex-wrap items-center gap-1.5 bg-muted/40 p-1 rounded-lg border">
                  <span className="text-[11px] font-bold uppercase text-muted-foreground px-1.5 hidden md:inline">Download:</span>
                  <button 
                    onClick={() => handleExportSummary('excel')}
                    disabled={!summaryReportData || summaryLoading}
                    className="px-3 py-1.5 bg-emerald-600 text-white rounded-md text-xs font-bold hover:bg-emerald-700 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    title={summaryReportData ? "Download Excel format" : "Search and click View Report first"}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSummaryAuditPdf}
                    disabled={!summaryReportData || summaryLoading || exportingAuditPdf}
                    className="px-3 py-1.5 bg-sky-600 text-white rounded-md text-xs font-bold hover:bg-sky-700 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    title={summaryReportData ? "Download Final Audit Report PDF" : "Search and click View Report first"}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Final Audit Report PDF</span>
                  </button>
                  <button 
                    onClick={() => handleExportSummary('pdf', false)}
                    disabled={!summaryReportData || summaryLoading}
                    className="px-3 py-1.5 bg-blue-600 text-white rounded-md text-xs font-bold hover:bg-blue-700 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    title={summaryReportData ? "Download PDF format" : "Search and click View Report first"}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportSummary('pdf', true)}
                    disabled={!summaryReportData || summaryLoading || exporting}
                    className="px-3 py-1.5 bg-indigo-600 text-white rounded-md text-xs font-bold hover:bg-indigo-700 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    title={summaryReportData ? "Download Document with Final Audit Report PDF" : "Search and click View Report first"}
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>Document + Final Audit Report</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Employee Selection */}
              <div className="space-y-1.5 lg:col-span-2">
                <label className="text-xs font-bold uppercase text-muted-foreground flex items-center justify-between">
                  <span>Select Employee</span>
                  {summaryUserId !== 'all' && (
                    <button
                      onClick={() => setSummaryUserId('all')}
                      className="text-[11px] text-primary hover:underline lowercase font-normal"
                    >
                      clear selection
                    </button>
                  )}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative sm:w-1/2">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      value={summaryUserFilterText}
                      onChange={(e) => setSummaryUserFilterText(e.target.value)}
                      placeholder="Search employee name/ID..."
                      className="w-full pl-8 pr-3 py-2 bg-background border rounded-lg text-xs outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                  <select
                    value={summaryUserId}
                    onChange={(e) => setSummaryUserId(e.target.value)}
                    className="w-full sm:w-1/2 px-3 py-2 bg-background border rounded-lg text-xs font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="all">All Employees (Organization-wide)</option>
                    {filteredUsersForSummary.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName} {u.employeeId ? `[ID: ${u.employeeId}]` : ''} ({u.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Date Filter */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase text-muted-foreground">Date Filter</label>
                <select 
                  value={summaryDateRange}
                  onChange={e => setSummaryDateRange(e.target.value)}
                  className="w-full px-3 py-2 bg-background border rounded-lg text-xs outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="all">All Time</option>
                  <option value="30">Last 30 Days</option>
                  <option value="90">Last Quarter (90 Days)</option>
                  <option value="365">Year to Date (365 Days)</option>
                  <option value="custom">Custom Date Range</option>
                </select>
              </div>

              {summaryDateRange === 'custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase text-muted-foreground">From</label>
                    <input 
                      type="date"
                      value={summaryStartDate}
                      onChange={e => setSummaryStartDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-background border rounded-lg text-xs outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase text-muted-foreground">To</label>
                    <input 
                      type="date"
                      value={summaryEndDate}
                      onChange={e => setSummaryEndDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-background border rounded-lg text-xs outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* User Details & 5 Metric Summary Cards */}
          {summaryReportData && (
            <div className="space-y-6">
              {/* Selected User Banner */}
              <div className="bg-muted/30 p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center">
                    <User className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-foreground text-base flex items-center gap-2">
                      <span>{summaryReportData.userName}</span>
                      {summaryReportData.employeeId && summaryReportData.employeeId !== 'ALL' && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-mono font-bold">
                          ID: {summaryReportData.employeeId}
                        </span>
                      )}
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      {summaryReportData.departmentName} • {summaryReportData.email}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground font-medium">Overall Pass Rate</p>
                  <p className="text-xl font-extrabold text-foreground">{summaryReportData.passRate}%</p>
                </div>
              </div>

              {/* 5 Distinct Metric Cards */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                {/* 1. Total Assigned */}
                <div className="bg-card p-4 rounded-xl border border-blue-200/80 bg-blue-50/20 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-blue-700 uppercase tracking-wider">Total Assigned</span>
                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                      <ClipboardList className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <span className="text-2xl lg:text-3xl font-extrabold text-blue-950 font-mono">
                      {summaryReportData.totalAssigned}
                    </span>
                    <p className="text-[11px] text-blue-700/80 mt-0.5">Assigned assessments</p>
                  </div>
                </div>

                {/* 2. Total Completed */}
                <div className="bg-card p-4 rounded-xl border border-emerald-200/80 bg-emerald-50/20 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Completed</span>
                    <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <span className="text-2xl lg:text-3xl font-extrabold text-emerald-950 font-mono">
                      {summaryReportData.totalCompleted}
                    </span>
                    <p className="text-[11px] text-emerald-700/80 mt-0.5">Completed assessments</p>
                  </div>
                </div>

                {/* 3. Total Pass */}
                <div className="bg-card p-4 rounded-xl border border-green-200/80 bg-green-50/20 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-green-700 uppercase tracking-wider">Passed</span>
                    <div className="w-8 h-8 rounded-lg bg-green-100 text-green-700 flex items-center justify-center">
                      <Award className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <span className="text-2xl lg:text-3xl font-extrabold text-green-950 font-mono">
                      {summaryReportData.totalPass}
                    </span>
                    <p className="text-[11px] text-green-700/80 mt-0.5">Cleared criteria</p>
                  </div>
                </div>

                {/* 4. Total Fail */}
                <div className="bg-card p-4 rounded-xl border border-red-200/80 bg-red-50/20 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-red-700 uppercase tracking-wider">Failed</span>
                    <div className="w-8 h-8 rounded-lg bg-red-100 text-red-700 flex items-center justify-center">
                      <XCircle className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <span className="text-2xl lg:text-3xl font-extrabold text-red-950 font-mono">
                      {summaryReportData.totalFail}
                    </span>
                    <p className="text-[11px] text-red-700/80 mt-0.5">Needs re-assessment</p>
                  </div>
                </div>

                {/* 5. Total Pending */}
                <div className="bg-card p-4 rounded-xl border border-amber-200/80 bg-amber-50/20 shadow-sm col-span-2 md:col-span-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">Pending</span>
                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <span className="text-2xl lg:text-3xl font-extrabold text-amber-950 font-mono">
                      {summaryReportData.totalPending}
                    </span>
                    <p className="text-[11px] text-amber-700/80 mt-0.5">In review / progress</p>
                  </div>
                </div>
              </div>

              {/* Detailed Breakdown List Table */}
              <div className="bg-card rounded-2xl border shadow-sm overflow-hidden">
                <div className="p-5 border-b bg-muted/20 flex items-center justify-between">
                  <h4 className="font-bold text-base text-foreground flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-primary" />
                    Employee Assessment Records
                    <span className="text-xs font-normal text-muted-foreground px-2 py-0.5 bg-muted rounded-full">
                      {summaryReportData.items.length} records
                    </span>
                  </h4>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm border-collapse">
                    <thead className="bg-muted/50 border-b text-xs uppercase font-bold text-muted-foreground">
                      <tr>
                        <th className="py-3 px-4 w-12 text-center">#</th>
                        {summaryUserId === 'all' && <th className="py-3 px-4">Employee</th>}
                        <th className="py-3 px-4">Assessment Title</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Assigned Date</th>
                        <th className="py-3 px-4">Completed Date</th>
                        <th className="py-3 px-4 text-center">Score</th>
                        <th className="py-3 px-4 text-center">Result</th>
                        <th className="py-3 px-4">Assigned Reviewer</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Audit Report</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y text-xs">
                      {summaryReportData.items.length > 0 ? (
                        summaryReportData.items.map((item, idx) => (
                          <tr key={idx} className="hover:bg-muted/30 transition-colors">
                            <td className="py-3 px-4 text-center font-mono text-muted-foreground">{item.sNo}</td>
                            {summaryUserId === 'all' && (
                              <td className="py-3 px-4 font-semibold text-foreground">{item.employeeName || '-'}</td>
                            )}
                            <td className="py-3 px-4 font-medium text-foreground">{item.title}</td>
                            <td className="py-3 px-4 text-muted-foreground">
                              <span className="px-2 py-0.5 rounded-md bg-muted text-[11px] font-medium">
                                {item.type}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-muted-foreground font-mono">{item.assignedDate}</td>
                            <td className="py-3 px-4 text-muted-foreground font-mono">{item.completedDate}</td>
                            <td className="py-3 px-4 text-center font-bold font-mono text-foreground">{item.score}</td>
                            <td className="py-3 px-4 text-center">
                              <span
                                className={cn(
                                  'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide inline-block',
                                  item.status === 'Pass' && 'bg-emerald-100 text-emerald-800 border border-emerald-200',
                                  item.status === 'Fail' && 'bg-red-100 text-red-800 border border-red-200',
                                  item.status === 'Pending Review' && 'bg-amber-100 text-amber-800 border border-amber-200',
                                  item.status === 'In Progress' && 'bg-blue-100 text-blue-800 border border-blue-200',
                                  item.status === 'Not Started' && 'bg-slate-100 text-slate-700 border border-slate-200'
                                )}
                              >
                                {item.status}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-muted-foreground">{item.reviewer}</td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openRowAuditReport({
                                      submissionId: item.submissionId,
                                      assignmentId: item.assignmentId,
                                      templateId: item.templateId,
                                      employeeUid: item.employeeUid
                                    })
                                  }
                                  disabled={auditModalLoading}
                                  className="px-2.5 py-1 border rounded-md text-[11px] font-bold text-primary hover:bg-primary/10 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                  title="View Final Audit Report (Changes & Activities)"
                                >
                                  <History className="w-3.5 h-3.5" />
                                  <span>Audit Trail</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadRowAuditReportPdf({
                                      submissionId: item.submissionId,
                                      assignmentId: item.assignmentId,
                                      templateId: item.templateId,
                                      employeeUid: item.employeeUid
                                    })
                                  }
                                  disabled={exportingAuditPdf}
                                  className="p-1.5 border rounded-md text-sky-700 hover:bg-sky-50 transition-colors shrink-0"
                                  title="Final Audit Report PDF"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                </button>
                                {item.submissionId && (item.status === 'Pass' || item.status === 'Fail') && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => downloadIndividualReport(item.submissionId!, false)}
                                      disabled={exporting}
                                      className="p-1.5 border rounded-md text-primary hover:bg-primary/10 transition-colors shrink-0 disabled:opacity-50"
                                      title="Download Report PDF"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => downloadIndividualReport(item.submissionId!, true)}
                                      disabled={exporting}
                                      className="p-1.5 border border-indigo-200 bg-indigo-50 rounded-md text-indigo-700 hover:bg-indigo-100 transition-colors shrink-0 disabled:opacity-50"
                                      title="Download Document with Final Audit Report"
                                    >
                                      <FileCheck2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={summaryUserId === 'all' ? 10 : 9} className="py-12 text-center text-muted-foreground">
                            <div className="flex flex-col items-center justify-center gap-2">
                              <ClipboardList className="w-8 h-8 text-muted-foreground/40" />
                              <p className="font-semibold">No training or assessment records found.</p>
                              <p className="text-xs text-muted-foreground">Try adjusting the employee selection or date filter.</p>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {!summaryReportData && !summaryLoading && (
            <div className="bg-card rounded-2xl border border-dashed p-10 text-center space-y-4 shadow-sm">
              <div className="w-14 h-14 bg-primary/10 text-primary rounded-2xl flex items-center justify-center mx-auto">
                <Search className="w-7 h-7" />
              </div>
              <div className="max-w-md mx-auto space-y-1">
                <h4 className="font-bold text-base text-foreground">View Assessment Performance Summary</h4>
                <p className="text-xs text-muted-foreground">
                  Select an employee filter or date range above, then click <span className="font-semibold text-primary">View Report</span> to generate the assessment report. Once viewed, choose your desired download format (Excel or PDF).
                </p>
              </div>
              <button
                onClick={() => handleGenerateSummaryReport()}
                className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:opacity-90 transition-all inline-flex items-center gap-2 shadow-sm"
              >
                <Eye className="w-4 h-4" />
                <span>View Report Now</span>
              </button>
            </div>
          )}
        </div>
      ) : activeReportTab === 'custom' ? (
        <div className="bg-card rounded-2xl border shadow-sm overflow-hidden">
          <div className="p-6 border-b flex flex-wrap items-center justify-between gap-3 bg-muted/30">
            <h3 className="font-bold text-lg">Custom Report Builder</h3>
            <div className="flex flex-wrap gap-2">
              <button 
                onClick={() => handleView('Custom Report')}
                className="px-4 py-2 bg-accent text-accent-foreground rounded-lg text-sm font-bold hover:opacity-90 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Eye className="w-4 h-4" />
                <span>View Report</span>
              </button>
              <button 
                onClick={() => handleExport('Custom Report', 'excel')}
                className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-bold hover:bg-emerald-700 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadCustomAuditPdf('Custom Report')}
                disabled={exportingAuditPdf}
                className="px-4 py-2 bg-sky-600 text-white rounded-lg text-sm font-bold hover:bg-sky-700 disabled:opacity-60 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <History className="w-4 h-4" />
                <span>Final Audit Report PDF</span>
              </button>
              <button 
                onClick={() => handleExport('Custom Report', 'pdf', false)}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-bold hover:opacity-90 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport('Custom Report', 'pdf', true)}
                disabled={exporting}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-bold hover:bg-indigo-700 disabled:opacity-60 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>Document + Final Audit Report</span>
              </button>
            </div>
          </div>
          <div className="p-8 grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-6">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase text-muted-foreground">Date Range</label>
              <select 
                value={filters.dateRange}
                onChange={e => setFilters({...filters, dateRange: e.target.value})}
                className="w-full px-3 py-2 bg-background border rounded-lg outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">All Time</option>
                <option value="30">Last 30 Days</option>
                <option value="90">Last Quarter</option>
                <option value="365">Year to Date</option>
                <option value="custom">Custom Range</option>
              </select>
            </div>
            {filters.dateRange === 'custom' && (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Start Date</label>
                  <input 
                    type="date"
                    value={filters.startDate}
                    onChange={e => setFilters({...filters, startDate: e.target.value})}
                    className="w-full px-3 py-2 bg-background border rounded-lg outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-muted-foreground">End Date</label>
                  <input 
                    type="date"
                    value={filters.endDate}
                    onChange={e => setFilters({...filters, endDate: e.target.value})}
                    className="w-full px-3 py-2 bg-background border rounded-lg outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </>
            )}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase text-muted-foreground">Employee</label>
              <select 
                value={filters.userId}
                onChange={e => setFilters({...filters, userId: e.target.value})}
                className="w-full px-3 py-2 bg-background border rounded-lg outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">All Employees</option>
                {users.map(u => (
                  <option key={u.uid} value={u.uid}>{u.displayName}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase text-muted-foreground">Department</label>
              <select 
                value={filters.departmentId}
                onChange={e => setFilters({...filters, departmentId: e.target.value})}
                className="w-full px-3 py-2 bg-background border rounded-lg outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">All Departments</option>
                {departments.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase text-muted-foreground">Assessment</label>
              <select 
                value={filters.templateId}
                onChange={e => setFilters({...filters, templateId: e.target.value})}
                className="w-full px-3 py-2 bg-background border rounded-lg outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">All Templates</option>
                {templates.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase text-muted-foreground">Result Status</label>
              <select 
                value={filters.status}
                onChange={e => setFilters({...filters, status: e.target.value})}
                className="w-full px-3 py-2 bg-background border rounded-lg outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">All Results</option>
                <option value="pass">Pass Only</option>
                <option value="fail">Fail Only</option>
                <option value="retest">Re-assessment Required</option>
              </select>
            </div>
          </div>
        </div>
      ) : (
        /* Report-Wise Audit Trail Tab */
        (() => {
          const enrichedLogs = auditLogs.map(l =>
            enrichAuditLogEntry(l, auditUsers, {
              submissions: auditSubmissions,
              assignments: auditAssignments,
              evaluations: auditEvaluations,
              registers: auditRegisters,
              templates: auditTemplates,
              departments: auditDepartments,
              templateConfig: auditTemplateConfig
            })
          );

          const auditEntityCounts = {
            all: enrichedLogs.length,
            assessment_report: enrichedLogs.filter(l => l.resolvedEntityType === 'assessment_report').length,
            training_register: enrichedLogs.filter(l => l.resolvedEntityType === 'training_register').length,
            template: enrichedLogs.filter(l => l.resolvedEntityType === 'template').length,
            assignment: enrichedLogs.filter(l => l.resolvedEntityType === 'assignment').length,
            system: enrichedLogs.filter(l => l.resolvedEntityType === 'system').length
          };

          const reportCategoryGroups = [
            { key: 'assessment_report', label: 'Evaluation Reports' },
            { key: 'training_register', label: 'Training Registers' },
            { key: 'template', label: 'Templates' },
            { key: 'assignment', label: 'Assignments' },
            { key: 'system', label: 'System / Auth' }
          ] as const;

          const filteredEntities = reportEntityOptions.filter(opt =>
            auditCategoryFilter === 'all' ? true : opt.type === auditCategoryFilter
          );

          const selectedSubmission = selectedAuditEntityId !== 'all'
            ? auditSubmissions.find(s => s.id === selectedAuditEntityId)
            : undefined;
          const selectedRegister = selectedAuditEntityId !== 'all'
            ? auditRegisters.find(r => r.id === selectedAuditEntityId)
            : undefined;

          const selectedAssignment = selectedAuditEntityId !== 'all'
            ? auditAssignments.find(a => a.id === selectedAuditEntityId)
            : undefined;

          const selectedTemplate = selectedAuditEntityId !== 'all'
            ? auditTemplates.find(t => t.id === selectedAuditEntityId)
            : undefined;

          let selectedLifecycleSummary: LifecycleReportSummary | null = null;
          if (selectedSubmission) {
            const assign = auditAssignments.find(a => a.id === selectedSubmission.assignmentId);
            const ev = auditEvaluations.find(e => e.submissionId === selectedSubmission.id);
            const tmpl = auditTemplates.find(t => t.id === (selectedSubmission.templateId || assign?.templateId));
            selectedLifecycleSummary = buildEvaluationReportLifecycle({
              submission: selectedSubmission,
              assignment: assign,
              evaluation: ev,
              template: tmpl,
              users: auditUsers,
              departments: auditDepartments,
              logs: auditLogs,
              templateConfig: auditTemplateConfig
            });
          } else if (selectedRegister) {
            selectedLifecycleSummary = buildTrainingRegisterLifecycle({
              register: selectedRegister,
              users: auditUsers,
              logs: auditLogs,
              templateConfig: auditTemplateConfig
            });
          } else if (selectedAssignment) {
            const sub = auditSubmissions.find(s => s.assignmentId === selectedAssignment.id) || null;
            const ev = sub ? auditEvaluations.find(e => e.submissionId === sub.id) || null : null;
            const tmpl = auditTemplates.find(t => t.id === selectedAssignment.templateId) || null;
            selectedLifecycleSummary = buildEvaluationReportLifecycle({
              submission: sub,
              assignment: selectedAssignment,
              evaluation: ev,
              template: tmpl,
              users: auditUsers,
              departments: auditDepartments,
              logs: auditLogs,
              templateConfig: auditTemplateConfig
            });
          } else if (selectedTemplate) {
            selectedLifecycleSummary = buildTemplateLifecycle({
              template: selectedTemplate,
              users: auditUsers,
              logs: auditLogs
            });
          } else if (selectedAuditEntityId !== 'all') {
            const matchedOpt = reportEntityOptions.find(o => o.id === selectedAuditEntityId);
            selectedLifecycleSummary = buildGenericEntityLifecycle({
              entityType: (matchedOpt?.type || 'system') as AuditEntityCategory,
              entityId: selectedAuditEntityId,
              entityTitle: matchedOpt?.label || selectedAuditEntityId,
              logs: auditLogs,
              users: auditUsers,
              context: {
                submissions: auditSubmissions,
                assignments: auditAssignments,
                evaluations: auditEvaluations,
                registers: auditRegisters,
                templates: auditTemplates,
                departments: auditDepartments,
                templateConfig: auditTemplateConfig
              }
            });
          }

          const filteredAuditLogs = enrichedLogs.filter(log => {
            const resolvedType = log.resolvedEntityType;
            if (auditCategoryFilter !== 'all' && resolvedType !== auditCategoryFilter) {
              return false;
            }
            if (selectedAuditEntityId !== 'all') {
              const matchesId = selectedSubmission
                ? matchesSubmissionOrAssignmentLog(log, selectedSubmission.id, selectedSubmission.assignmentId)
                : log.entityId === selectedAuditEntityId ||
                  log.details?.submissionId === selectedAuditEntityId ||
                  log.details?.registerId === selectedAuditEntityId ||
                  log.details?.templateId === selectedAuditEntityId ||
                  log.details?.assignmentId === selectedAuditEntityId ||
                  (Array.isArray(log.details?.assignmentIds) && log.details.assignmentIds.includes(selectedAuditEntityId));
              if (!matchesId) return false;
            }
            if (auditSearchText.trim()) {
              const q = auditSearchText.toLowerCase();
              const safeDetails = sanitizeAuditDetails(log.details);
              const safeChanges = sanitizeAuditChanges(log.changes) || [];
              const involvedText = log.involvedParties
                .map(p => `${p.roleInActivity} ${p.name} ${p.email || ''} ${p.employeeId || ''}`)
                .join(' ');
              const hay = `${log.stage} ${log.when} ${sanitizeAuditDisplayText(log.why)} ${sanitizeAuditDisplayText(log.action)} ${log.module} ${resolvedType} ${log.entityTitle || ''} ${log.entityId || ''} ${log.actor.name} ${log.actor.email} ${log.actor.employeeId || ''} ${log.actor.role || ''} ${involvedText} ${log.notifiedOnFinish.join(' ')} ${sanitizeAuditDisplayText(log.nextAfterFinish)} ${JSON.stringify(safeDetails)} ${JSON.stringify(safeChanges)}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          const handleExportAuditPdf = async () => {
            if (selectedLifecycleSummary) {
              setExportingAuditPdf(true);
              try {
                await generateFinalAuditReportPdf(selectedLifecycleSummary, branding);
                toast.success('Final Audit Report PDF downloaded');
              } catch (err) {
                console.error('Error generating Final Audit Report PDF:', err);
                toast.error('Failed to generate Final Audit Report PDF');
              } finally {
                setExportingAuditPdf(false);
              }
              return;
            }
            if (filteredAuditLogs.length === 0) {
              toast.error('No audit trail entries to export.');
              return;
            }
            setExportingAuditPdf(true);
            try {
              const activeCategoryLabel =
                reportCategoryGroups.find(c => c.key === auditCategoryFilter)?.label || 'Report-Wise Audit Trail';
              await generateAuditLogsListPdf(
                filteredAuditLogs,
                `${auditCategoryFilter === 'all' ? 'All Reports Audit Trail' : activeCategoryLabel} — Final Audit Report`,
                branding,
                {
                  filenamePrefix: `report_audit_${auditCategoryFilter}_final_report`,
                  status: `${filteredAuditLogs.length} Audited Event${filteredAuditLogs.length === 1 ? '' : 's'}`
                }
              );
              toast.success('Final Audit Report PDF downloaded');
            } catch (err) {
              console.error('Error generating Final Audit Report PDF:', err);
              toast.error('Failed to generate Final Audit Report PDF');
            } finally {
              setExportingAuditPdf(false);
            }
          };

          const handleExportAuditCsv = () => {
            if (filteredAuditLogs.length === 0) {
              toast.error('No audit trail entries to export.');
              return;
            }
            const headers = [
              'Step',
              'Stage',
              'Timestamp',
              'When (Timing / Context)',
              'Report / Entity Type',
              'Report / Entity ID',
              'Report Title',
              'Action',
              'View Details / Purpose',
              'Who Initiated',
              'Performed By (Name)',
              'Performed By Employee ID',
              'Performed By Email ID',
              'Performed By Role',
              'To Whom It Triggered / Involved',
              'To Whom Triggered / Notified',
              'Completion & Again Trigger 2nd Party',
              'Field Changes',
              'View Details'
            ];
            const csv = [
              headers.join(','),
              ...filteredAuditLogs.map((l, idx) => {
                const safeChanges = sanitizeAuditChanges(l.changes) || [];
                const safeDetails = sanitizeAuditDetails(l.details);
                const involved = l.involvedParties
                  .map(p => `${p.roleInActivity}: ${p.name}${p.employeeId ? ` [${p.employeeId}]` : ''}${p.email ? ` (${p.email})` : ''}`)
                  .join(' | ')
                  .replace(/"/g, '""');
                const notified = l.notifiedOnFinish.join(' | ').replace(/"/g, '""');
                return [
                  `"${String(idx + 1).padStart(2, '0')}"`,
                  `"${l.stage}"`,
                  `"${formatAuditTimestamp(l.timestamp)}"`,
                  `"${(l.when || '').replace(/"/g, '""')}"`,
                  `"${l.resolvedEntityType}"`,
                  `"${l.entityId || ''}"`,
                  `"${normalizeSyMetricText(l.entityTitle || '').replace(/"/g, '""')}"`,
                  `"${normalizeSyMetricText(sanitizeAuditDisplayText(l.action)).replace(/"/g, '""')}"`,
                  `"${normalizeSyMetricText(sanitizeAuditDisplayText(l.why)).replace(/"/g, '""')}"`,
                  `"${normalizeSyMetricText(l.initiatedBy ? formatActorInline(l.initiatedBy) : formatActorInline(l.actor)).replace(/"/g, '""')}"`,
                  `"${normalizeSyMetricText(l.actor.name).replace(/"/g, '""')}"`,
                  `"${(l.actor.employeeId || '—').replace(/"/g, '""')}"`,
                  `"${(l.actor.email || '—').replace(/"/g, '""')}"`,
                  `"${(l.actor.role || '').replace(/"/g, '""')}"`,
                  `"${involved}"`,
                  `"${notified}"`,
                  `"${normalizeSyMetricText(sanitizeAuditDisplayText(l.nextAfterFinish)).replace(/"/g, '""')}"`,
                  `"${safeChanges.map(c => `${c.field}: ${c.from ?? '-'} -> ${c.to ?? '-'}`).join('; ').replace(/"/g, '""')}"`,
                  `"${formatDetailEntries(safeDetails).map(d => `${d.label}: ${d.value}`).join(' | ').replace(/"/g, '""')}"`
                ].join(',');
              })
            ].join('\n');
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = `report_audit_trail_${new Date().toISOString().split('T')[0]}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            toast.success('Report-wise audit trail exported');
          };

          return (
            <div className="space-y-6">
              <div className="bg-card rounded-2xl border shadow-sm p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
                  <div>
                    <h3 className="font-bold text-lg flex items-center gap-2">
                      <History className="w-5 h-5 text-primary" />
                      <span>Report-Wise Audit Trail</span>
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Inspect full end-to-end activity history showing steps, stages, timestamps, actions, performer employee IDs, and email IDs.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={loadReportAuditTrail}
                      disabled={auditLoading}
                      className="px-3.5 py-2 border rounded-lg text-xs font-bold hover:bg-accent transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={cn('w-3.5 h-3.5', auditLoading && 'animate-spin')} />
                      <span>Refresh</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportAuditPdf}
                      disabled={exportingAuditPdf}
                      className="px-3.5 py-2 bg-sky-600 text-white rounded-lg text-xs font-bold hover:bg-sky-700 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {exportingAuditPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                      <span>Final Audit Report PDF</span>
                    </button>
                    {(() => {
                      const evaluatedSub =
                        selectedSubmission &&
                        auditEvaluations.some(e => e.submissionId === selectedSubmission.id)
                          ? selectedSubmission
                          : selectedLifecycleSummary?.entityType === 'assessment_report' &&
                            auditEvaluations.some(e => e.submissionId === selectedLifecycleSummary?.entityId)
                          ? auditSubmissions.find(s => s.id === selectedLifecycleSummary?.entityId)
                          : undefined;
                      if (evaluatedSub) {
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => downloadIndividualReport(evaluatedSub.id, false)}
                              disabled={exporting}
                              className="px-3.5 py-2 bg-primary text-primary-foreground rounded-lg text-xs font-bold hover:opacity-90 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadIndividualReport(evaluatedSub.id, true)}
                              disabled={exporting}
                              className="px-3.5 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                            >
                              <FileCheck2 className="w-3.5 h-3.5" />
                              <span>Download Document with Final Audit Report</span>
                            </button>
                          </>
                        );
                      }
                      if (selectedRegister && selectedLifecycleSummary) {
                        return (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                setExporting(true);
                                try {
                                  await trainingRegisterService.generateTrainingRegisterPDF(selectedRegister, branding);
                                  toast.success('Training Register PDF downloaded');
                                } finally {
                                  setExporting(false);
                                }
                              }}
                              disabled={exporting}
                              className="px-3.5 py-2 bg-primary text-primary-foreground rounded-lg text-xs font-bold hover:opacity-90 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setExporting(true);
                                try {
                                  await trainingRegisterService.generateTrainingRegisterPDF(selectedRegister, branding, {
                                    lifecycleSummary: selectedLifecycleSummary
                                  });
                                  toast.success('Document with Final Audit Report downloaded');
                                } finally {
                                  setExporting(false);
                                }
                              }}
                              disabled={exporting}
                              className="px-3.5 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                            >
                              <FileCheck2 className="w-3.5 h-3.5" />
                              <span>Download Document with Final Audit Report</span>
                            </button>
                          </>
                        );
                      }
                      return null;
                    })()}
                    <button
                      type="button"
                      onClick={handleExportAuditCsv}
                      className="px-3.5 py-2 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export CSV</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase text-muted-foreground">Report / Entity Type</label>
                    <select
                      value={auditCategoryFilter}
                      onChange={(e) => {
                        setAuditCategoryFilter(e.target.value);
                        setSelectedAuditEntityId('all');
                      }}
                      className="w-full px-3 py-2 bg-background border rounded-lg text-xs outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="all">All Report / Entity Types ({auditEntityCounts.all})</option>
                      <option value="assessment_report">Evaluation Reports ({auditEntityCounts.assessment_report})</option>
                      <option value="training_register">Training Registers ({auditEntityCounts.training_register})</option>
                      <option value="template">Templates ({auditEntityCounts.template})</option>
                      <option value="assignment">Assignments ({auditEntityCounts.assignment})</option>
                      <option value="system">System / Auth ({auditEntityCounts.system})</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase text-muted-foreground">Select Specific Report (Full Lifecycle)</label>
                    <select
                      value={
                        selectedAuditEntityId === 'all' && auditCategoryFilter !== 'all'
                          ? `__category:${auditCategoryFilter}`
                          : selectedAuditEntityId
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'all') {
                          setAuditCategoryFilter('all');
                          setSelectedAuditEntityId('all');
                        } else if (val.startsWith('__category:')) {
                          setAuditCategoryFilter(val.replace('__category:', ''));
                          setSelectedAuditEntityId('all');
                        } else {
                          setSelectedAuditEntityId(val);
                        }
                      }}
                      className="w-full px-3 py-2 bg-background border rounded-lg text-xs outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="all">All Report / Entity Types ({auditEntityCounts.all})</option>
                      <optgroup label="Category-Wise Reports">
                        <option value="__category:assessment_report">Evaluation Reports ({auditEntityCounts.assessment_report})</option>
                        <option value="__category:training_register">Training Registers ({auditEntityCounts.training_register})</option>
                        <option value="__category:template">Templates ({auditEntityCounts.template})</option>
                        <option value="__category:assignment">Assignments ({auditEntityCounts.assignment})</option>
                        <option value="__category:system">System / Auth ({auditEntityCounts.system})</option>
                      </optgroup>
                      {reportCategoryGroups.map((cat) => {
                        if (auditCategoryFilter !== 'all' && auditCategoryFilter !== cat.key) return null;
                        const groupItems = filteredEntities.filter((ent) => ent.type === cat.key);
                        if (groupItems.length === 0) return null;
                        return (
                          <optgroup key={cat.key} label={`${cat.label} (${groupItems.length})`}>
                            {groupItems.map((ent) => (
                              <option key={ent.id} value={ent.id}>
                                {ent.label}
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold uppercase text-muted-foreground">Search Initiator / Triggered To / Details</label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <input
                        type="text"
                        value={auditSearchText}
                        onChange={(e) => setAuditSearchText(e.target.value)}
                        placeholder="Search initiator, triggered user, completion, 2nd party..."
                        className="w-full pl-8 pr-3 py-2 bg-background border rounded-lg text-xs outline-none focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {selectedLifecycleSummary ? (
                <AuditLifecyclePanel
                  summary={selectedLifecycleSummary}
                  title={
                    selectedLifecycleSummary.entityType === 'training_register'
                      ? 'Training Register — Final Audit Report (Changes & Activities)'
                      : selectedLifecycleSummary.entityType === 'template'
                      ? 'Questionnaire Template — Final Audit Report (Changes & Activities)'
                      : 'Report-Wise Final Audit Report (Changes & Activities)'
                  }
                />
              ) : (
              <div className="bg-card rounded-2xl border shadow-sm overflow-hidden">
                <div className="p-4 border-b bg-muted/20 flex items-center justify-between">
                  <span className="text-sm font-bold">
                    Audit Timeline ({filteredAuditLogs.length} entries)
                  </span>
                </div>
                {auditLoading ? (
                  <div className="p-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading audit trail...
                  </div>
                ) : filteredAuditLogs.length === 0 ? (
                  <div className="p-12 text-center text-sm text-muted-foreground">
                    No audit trail entries matched your filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/50 border-b text-muted-foreground uppercase font-bold">
                        <tr>
                          <th className="px-4 py-3 whitespace-nowrap">Step</th>
                          <th className="px-4 py-3 whitespace-nowrap">Stage &amp; Timestamp</th>
                          <th className="px-4 py-3">Action &amp; View Details</th>
                          <th className="px-4 py-3 whitespace-nowrap">Who Initiated &amp; Performed By</th>
                          <th className="px-4 py-3">To Whom Triggered &amp; Completion / 2nd Party</th>
                          <th className="px-4 py-3">View Details &amp; Field Changes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {filteredAuditLogs.map((log, logIdx) => {
                          const detailPairs = formatDetailEntries(sanitizeAuditDetails(log.details));
                          const safeChanges = sanitizeAuditChanges(log.changes) || [];
                          const cleanAction = sanitizeAuditDisplayText(log.action);
                          const cleanWhy = sanitizeAuditDisplayText(log.why);
                          const conciseHandoff = formatConciseHandoff(log.notifiedOnFinish, log.nextAfterFinish);
                          const targetEntityId =
                            log.details?.submissionId ||
                            log.details?.registerId ||
                            log.entityId;
                          const canInspectLifecycle = Boolean(
                            targetEntityId && reportEntityOptions.some(opt => opt.id === targetEntityId)
                          );

                          return (
                            <tr key={log.id} className="hover:bg-muted/20 transition-colors align-top">
                              <td className="px-4 py-3 font-mono tabular-nums font-semibold text-foreground whitespace-nowrap">
                                {String(logIdx + 1).padStart(2, '0')}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <p className="font-semibold text-foreground">{log.stage}</p>
                                <p className="font-mono tabular-nums text-[11px] text-muted-foreground mt-0.5">{formatAuditTimestamp(log.timestamp)}</p>
                                {log.when && (
                                  <p className="text-[10px] text-foreground/80 font-medium whitespace-normal max-w-[160px] mt-1">
                                    When: {log.when}
                                  </p>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <div className="space-y-1 min-w-[200px] max-w-xs">
                                  <p className="text-[10px] font-bold uppercase text-primary">
                                    {log.resolvedEntityType.replace(/_/g, ' ')}
                                  </p>
                                  <p className="font-bold text-foreground">{normalizeSyMetricText(cleanAction)}</p>
                                  {cleanWhy && (
                                    <p className="text-[11px] text-muted-foreground leading-snug bg-muted/40 px-2 py-1 rounded border">
                                      <span className="font-bold text-foreground">Details: </span>{normalizeSyMetricText(cleanWhy)}
                                    </p>
                                  )}
                                  {log.entityTitle && <p className="font-semibold text-foreground">{normalizeSyMetricText(log.entityTitle)}</p>}
                                  {log.entityId && <p className="text-[10px] font-mono tabular-nums text-muted-foreground">ID: {log.entityId}</p>}
                                  <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedReportAuditLog(log)}
                                      className="text-[10px] font-bold text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                    >
                                      <Eye className="w-3 h-3" />
                                      <span>Inspect Activity</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDownloadAuditLogPdf(log, true)}
                                      disabled={exportingAuditPdf}
                                      className="text-[10px] font-bold text-sky-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
                                      title="Download Final Audit Report PDF for this entry"
                                    >
                                      <Download className="w-3 h-3" />
                                      <span>Download PDF</span>
                                    </button>
                                    {canInspectLifecycle && selectedAuditEntityId !== targetEntityId && (
                                      <button
                                        type="button"
                                        onClick={() => setSelectedAuditEntityId(String(targetEntityId))}
                                        className="text-[10px] font-bold text-blue-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                      >
                                        <History className="w-3 h-3" />
                                        <span>Final Audit Report</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="space-y-1 min-w-[185px]">
                                  <div>
                                    <p className="font-bold text-foreground">{normalizeSyMetricText(log.actor.name)}</p>
                                    <p className="text-[11px] text-muted-foreground">
                                      Employee ID: <span className="font-mono tabular-nums font-semibold text-foreground">{log.actor.employeeId || '—'}</span>
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                      Email ID: <span className="font-mono text-foreground">{log.actor.email || '—'}</span>
                                    </p>
                                    {log.actor.role && (
                                      <p className="text-[10px] text-primary font-semibold mt-0.5">{log.actor.role}</p>
                                    )}
                                  </div>
                                  {log.initiatedBy && log.initiatedBy.name !== log.actor.name && (
                                    <div className="pt-1 border-t border-dashed">
                                      <p className="text-[10px] font-bold uppercase text-blue-700">Who Initiated</p>
                                      <p className="text-[11px] font-semibold text-foreground">{normalizeSyMetricText(formatActorInline(log.initiatedBy))}</p>
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="min-w-[250px] max-w-md space-y-2">
                                  <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                                      <Users className="w-3 h-3 text-primary" />
                                      <span>Involved ({log.involvedParties.length})</span>
                                    </p>
                                    <div className="flex flex-wrap gap-1">
                                      {log.involvedParties.slice(0, 4).map((p, pIdx) => (
                                        <span key={pIdx} className="px-1.5 py-0.5 rounded bg-muted/60 border text-[10px]">
                                          <strong className="text-primary">{sanitizeAuditDisplayText(p.roleInActivity)}:</strong> {p.name}
                                        </span>
                                      ))}
                                      {log.involvedParties.length > 4 && (
                                        <button
                                          type="button"
                                          onClick={() => setSelectedReportAuditLog(log)}
                                          className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-bold hover:underline"
                                        >
                                          +{log.involvedParties.length - 4} more
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {conciseHandoff && (
                                    <div className="p-2 rounded-lg bg-amber-50/50 border border-amber-200/70 space-y-0.5">
                                      <p className="text-[10px] font-bold uppercase text-amber-800 flex items-center gap-1">
                                        <BellRing className="w-3 h-3" />
                                        <span>To Whom Triggered &amp; Next Step</span>
                                      </p>
                                      <p className="text-[11px] font-medium text-foreground leading-snug">
                                        {normalizeSyMetricText(conciseHandoff)}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3 space-y-1.5 min-w-[220px] max-w-md">
                                {safeChanges.length > 0 && (
                                  <div className="bg-muted/40 p-2 rounded border space-y-0.5">
                                    {safeChanges.map((c, cIdx) => (
                                      <div key={cIdx} className="flex flex-wrap gap-1.5">
                                        <span className="font-bold">{sanitizeAuditDisplayText(c.field)}:</span>
                                        <span className="text-rose-600 line-through">{String(c.from ?? '-')}</span>
                                        <span>-&gt;</span>
                                        <span className="text-emerald-700 font-semibold">{String(c.to ?? '-')}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {detailPairs.length > 0 && (
                                  <div className="grid grid-cols-1 gap-y-1 text-[11px]">
                                    {detailPairs.map((pair, dIdx) => (
                                      <div key={dIdx}>
                                        <span className="font-bold text-muted-foreground">{pair.label}: </span>
                                        <span className="text-foreground break-words">{pair.value}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {safeChanges.length === 0 && detailPairs.length === 0 && (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              )}
            </div>
          );
        })()
      )}
      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-card w-full max-w-6xl max-h-[90vh] rounded-2xl border shadow-2xl flex flex-col">
            <div className="p-6 border-b flex items-center justify-between bg-muted/10">
              <div className="flex items-center gap-4">
                <BrandLogo area="reports" size="lg" />
                <div>
                  <h3 className="text-xl font-bold">{reportCompanyName}</h3>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-primary">{previewData.title}</span>
                    <span className="text-muted-foreground">•</span>
                    <span className="text-sm text-muted-foreground">Showing {previewData.rows.length} records</span>
                  </div>
                </div>
              </div>
              <button 
                onClick={() => setPreviewData(null)}
                className="p-2 hover:bg-accent rounded-full transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-6">
              <div className="border rounded-xl overflow-hidden">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      {previewData.headers.map((header, i) => (
                        <th key={i} className="px-4 py-3 font-bold">{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {previewData.rows.length > 0 ? (
                      previewData.rows.map((row, i) => (
                        <tr key={i} className="hover:bg-muted/30 transition-colors">
                          {row.map((cell: any, j: number) => (
                            <td key={j} className="px-4 py-3">
                              {typeof cell === 'object' && cell?.type === 'action' ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={() => viewIndividualReport(cell.submissionId)}
                                    disabled={cell.disabled}
                                    className="p-2 hover:bg-primary/10 rounded-lg text-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    title="View Individual Report"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      downloadRowAuditReportPdf({
                                        submissionId: cell.submissionId,
                                        assignmentId: cell.assignmentId
                                      })
                                    }
                                    disabled={exportingAuditPdf}
                                    className="p-2 hover:bg-sky-50 rounded-lg text-sky-700 disabled:opacity-50 transition-colors"
                                    title="Final Audit Report PDF"
                                  >
                                    <FileText className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => downloadIndividualReport(cell.submissionId, false)}
                                    disabled={cell.disabled}
                                    className="p-2 hover:bg-primary/10 rounded-lg text-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    title="Download PDF"
                                  >
                                    <Download className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => downloadIndividualReport(cell.submissionId, true)}
                                    disabled={cell.disabled}
                                    className="p-2 hover:bg-indigo-50 rounded-lg text-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    title="Download Document with Final Audit Report"
                                  >
                                    <FileCheck2 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openRowAuditReport({
                                        submissionId: cell.submissionId,
                                        assignmentId: cell.assignmentId
                                      })
                                    }
                                    className="p-2 hover:bg-sky-50 rounded-lg text-sky-700 transition-colors"
                                    title="View Final Audit Report (Changes & Activities)"
                                  >
                                    <History className="w-4 h-4" />
                                  </button>
                                </div>
                              ) : cell}
                            </td>
                          ))}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={previewData.headers.length} className="px-4 py-12 text-center text-muted-foreground italic">
                          No data found matching the selected criteria.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="p-6 border-t bg-muted/10 flex flex-wrap justify-end gap-3">
              <button 
                onClick={() => setPreviewData(null)}
                className="px-6 py-2 border rounded-lg font-bold hover:bg-accent transition-colors whitespace-nowrap shrink-0"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const title = previewData.title;
                  handleDownloadCustomAuditPdf(title);
                }}
                disabled={exportingAuditPdf}
                className="px-5 py-2 bg-sky-600 text-white rounded-lg font-bold hover:bg-sky-700 disabled:opacity-60 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                {exportingAuditPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <History className="w-4 h-4" />}
                <span>Final Audit Report PDF</span>
              </button>
              <button 
                onClick={() => {
                  const title = previewData.title;
                  setPreviewData(null);
                  handleExport(title, 'pdf', false);
                }}
                className="px-6 py-2 bg-primary text-primary-foreground rounded-lg font-bold hover:opacity-90 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const title = previewData.title;
                  setPreviewData(null);
                  handleExport(title, 'pdf', true);
                }}
                disabled={exporting}
                className="px-5 py-2 bg-indigo-600 text-white rounded-lg font-bold hover:bg-indigo-700 disabled:opacity-60 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>Download Document with Final Audit Report</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedIndividualReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-card w-full max-w-4xl max-h-[90vh] rounded-2xl border shadow-2xl flex flex-col">
            <div className="p-6 border-b flex items-center justify-between bg-muted/10">
              <div className="flex items-center gap-4">
                <BrandLogo area="reports" size="lg" />
                <div>
                  <h3 className="text-xl font-bold">{reportCompanyName}</h3>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-primary">Evaluation Report</span>
                    <span className="text-muted-foreground">•</span>
                    <p className="text-sm text-muted-foreground">
                      {selectedIndividualReport.user?.displayName} - {selectedIndividualReport.template?.name}
                    </p>
                  </div>
                </div>
              </div>
              <button 
                onClick={() => setSelectedIndividualReport(null)}
                className="p-2 hover:bg-accent rounded-full transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            
            <div className="flex-1 overflow-auto p-6 space-y-8">
              {/* Info Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h4 className="font-bold text-sm uppercase text-muted-foreground tracking-wider border-b pb-1">Employee Details</h4>
                  <div className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2 text-sm">
                    <span className="text-muted-foreground">Name:</span>
                    <span className="font-medium break-words">{selectedIndividualReport.user?.displayName || 'N/A'}</span>
                    <span className="text-muted-foreground">Employee ID:</span>
                    <span className="font-mono text-primary font-semibold break-words">{selectedIndividualReport.user?.employeeId || 'N/A'}</span>
                    <span className="text-muted-foreground">Email:</span>
                    <span className="font-medium break-all">{selectedIndividualReport.user?.email || 'N/A'}</span>
                    <span className="text-muted-foreground">Department:</span>
                    <span className="font-medium break-words">{selectedIndividualReport.dept?.name || 'N/A'}</span>
                    <span className="text-muted-foreground">Designation:</span>
                    <span className="font-medium break-words">{selectedIndividualReport.user?.designation || 'N/A'}</span>
                  </div>
                </div>
                <div className="space-y-3">
                  <h4 className="font-bold text-sm uppercase text-muted-foreground tracking-wider border-b pb-1">SOP Information</h4>
                  <div className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2 text-sm">
                    <span className="text-muted-foreground">SOP Name:</span>
                    <span className="font-medium break-words">{selectedIndividualReport.template?.name || 'N/A'}</span>
                    <span className="text-muted-foreground">SOP Version:</span>
                    <span className="font-mono font-bold text-primary">{formatQuestionnaireVersion(selectedIndividualReport.template?.version) || '—'}</span>
                    <span className="text-muted-foreground">Trainer Name:</span>
                    <span className="font-medium break-words">
                      {selectedIndividualReport.reviewer?.displayName === 'System Admin' 
                        ? (selectedIndividualReport.user?.displayName || 'Super Admin') 
                        : (selectedIndividualReport.reviewer?.displayName || 'N/A')}
                    </span>
                    <span className="text-muted-foreground">Submitted At:</span>
                    <span className="font-medium">{formatDateTime(selectedIndividualReport.submission.submittedAt)}</span>
                    <span className="text-muted-foreground">Duration:</span>
                    <span className="font-medium">
                      {Math.floor(selectedIndividualReport.submission.durationTaken / 60)}m {selectedIndividualReport.submission.durationTaken % 60}s
                    </span>
                  </div>
                </div>
              </div>

              {/* SOP Overview */}
              {selectedIndividualReport.template?.description && (
                <div className="bg-muted/10 p-6 rounded-xl border">
                  <p className="text-xs font-bold uppercase text-muted-foreground mb-1">Template Details</p>
                  <p className="text-sm text-foreground">{selectedIndividualReport.template.description}</p>
                </div>
              )}

              {/* Summary Card */}
              <div className="bg-muted/30 rounded-xl p-6 flex items-center justify-around border">
                <div className="text-center">
                  <p className="text-sm text-muted-foreground uppercase font-bold mb-1">Result</p>
                  <span className={cn(
                    "px-4 py-1 rounded-full text-lg font-bold",
                    selectedIndividualReport.evaluation.result === 'pass' 
                      ? "bg-emerald-100 text-emerald-700" 
                      : "bg-red-100 text-red-700"
                  )}>
                    {selectedIndividualReport.evaluation.result.toUpperCase()}
                  </span>
                </div>
                <div className="w-px h-12 bg-border" />
                <div className="text-center">
                  <p className="text-sm text-muted-foreground uppercase font-bold mb-1">Final Score</p>
                  <span className="text-3xl font-bold text-primary">
                    {selectedIndividualReport.evaluation.finalScore.toFixed(1)}%
                  </span>
                </div>
              </div>

              {/* Detailed Results */}
              <div className="space-y-4">
                <h4 className="font-bold text-lg">Detailed SOP Results</h4>
                <div className="border rounded-xl overflow-hidden">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-muted/50 border-b">
                      <tr>
                        <th className="px-4 py-3 font-bold w-12 text-center">#</th>
                        <th className="px-4 py-3 font-bold">Question</th>
                        <th className="px-4 py-3 font-bold">Employee Answer</th>
                        <th className="px-4 py-3 font-bold w-32 text-center">Result</th>
                        <th className="px-4 py-3 font-bold">Comments</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {selectedIndividualReport.template.questions.map((q: any, index: number) => {
                        const score = selectedIndividualReport.evaluation.questionScores[q.id] || 0;
                        const isCorrect = score > 0;
                        const answer = selectedIndividualReport.submission.answers[q.id];
                        
                        const formatAnswer = (ans: any) => {
                          if (ans === undefined || ans === null) return '-';
                          if (typeof ans === 'string') return ans;
                          if (Array.isArray(ans)) return ans.join(', ');
                          if (typeof ans === 'object' && ans.name) return `File: ${ans.name}`;
                          return String(ans);
                        };

                        return (
                          <tr key={q.id} className="hover:bg-muted/30 transition-colors align-top">
                            <td className="px-4 py-3 text-center text-muted-foreground align-top whitespace-nowrap">{index + 1}</td>
                            <td className="px-4 py-3 font-medium align-top">{q.text}</td>
                            <td className="px-4 py-3 text-muted-foreground align-top break-words">
                              {formatAnswer(answer)}
                            </td>
                            <td className="px-4 py-3 text-center align-top whitespace-nowrap">
                              <span className={cn(
                                "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                isCorrect ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                              )}>
                                {isCorrect ? 'Correct' : 'Wrong'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-muted-foreground italic text-xs align-top break-words">
                              {selectedIndividualReport.evaluation.questionComments[q.id] || '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Reviewer Feedback */}
              <div className="space-y-4 bg-primary/5 p-6 rounded-xl border border-primary/10">
                <h4 className="font-bold text-lg flex items-center gap-2">
                  <ClipboardList className="w-5 h-5 text-primary" />
                  Reviewer Feedback
                </h4>
                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <p className="text-xs font-bold uppercase text-muted-foreground mb-1">Overall Comments</p>
                    <p className="text-sm">{selectedIndividualReport.evaluation.overallComments || 'No overall comments provided.'}</p>
                  </div>
                  <div className="pt-4 border-t flex flex-wrap justify-between items-center gap-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xs">
                        {(selectedIndividualReport.reviewer?.displayName === 'System Admin' ? (selectedIndividualReport.user?.displayName || 'Super Admin') : (selectedIndividualReport.reviewer?.displayName || 'Unknown Reviewer')).charAt(0)}
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Evaluated by</p>
                        <p className="text-sm font-bold">{selectedIndividualReport.reviewer?.displayName === 'System Admin' ? (selectedIndividualReport.user?.displayName || 'Super Admin') : (selectedIndividualReport.reviewer?.displayName || 'Unknown Reviewer')}</p>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground italic">
                      Reviewed on {formatDateTime(selectedIndividualReport.evaluation.reviewedAt)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Report-Wise Full Lifecycle Audit Trail */}
              {individualLifecycleSummary ? (
                <AuditLifecyclePanel
                  summary={individualLifecycleSummary}
                  compact
                  title="Complete Report Audit Trail (Initiation to Closure)"
                />
              ) : (
                <div className="space-y-3 bg-muted/20 p-5 rounded-xl border">
                  <h4 className="font-bold text-sm uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                    <History className="w-4 h-4 text-primary" />
                    <span>Report Audit Trail ({individualAuditLogs.length})</span>
                  </h4>
                  <p className="text-xs text-muted-foreground">No audit events recorded for this report yet.</p>
                </div>
              )}
            </div>

            <div className="p-6 border-t bg-muted/10 flex flex-wrap justify-end gap-3">
              <button 
                onClick={() => setSelectedIndividualReport(null)}
                className="px-6 py-2 border rounded-lg font-bold hover:bg-accent transition-colors whitespace-nowrap shrink-0"
              >
                Close
              </button>
              {individualLifecycleSummary && (
                <button
                  type="button"
                  onClick={async () => {
                    setExportingAuditPdf(true);
                    try {
                      await generateFinalAuditReportPdf(individualLifecycleSummary, branding);
                      toast.success('Final Audit Report PDF downloaded');
                    } catch (err) {
                      console.error('Failed to generate Final Audit Report PDF:', err);
                      toast.error('Failed to generate Final Audit Report PDF.');
                    } finally {
                      setExportingAuditPdf(false);
                    }
                  }}
                  disabled={exportingAuditPdf}
                  className="px-5 py-2 bg-sky-600 text-white rounded-lg font-bold hover:bg-sky-700 disabled:opacity-60 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  {exportingAuditPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <History className="w-4 h-4" />}
                  <span>Final Audit Report PDF</span>
                </button>
              )}
              <button 
                onClick={() => {
                  const subId = selectedIndividualReport.submission.id;
                  downloadIndividualReport(subId, false);
                }}
                disabled={exporting}
                className="px-6 py-2 bg-primary text-primary-foreground rounded-lg font-bold hover:opacity-90 disabled:opacity-60 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const subId = selectedIndividualReport.submission.id;
                  downloadIndividualReport(subId, true);
                }}
                disabled={exporting}
                className="px-5 py-2 bg-indigo-600 text-white rounded-lg font-bold hover:bg-indigo-700 disabled:opacity-60 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCheck2 className="w-4 h-4" />}
                <span>Download Document with Final Audit Report</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedReportAuditLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-card w-full max-w-4xl max-h-[90vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden">
            <div className="p-5 border-b flex items-center justify-between bg-muted/20">
              <div>
                <h3 className="text-lg font-bold text-foreground">
                  Activity Details, Participants, Notifications &amp; Handoff
                </h3>
                <p className="text-xs text-muted-foreground">
                  {selectedReportAuditLog.entityTitle || selectedReportAuditLog.action}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReportAuditLog(null)}
                className="p-2 hover:bg-accent rounded-full transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              <SingleActivityDetailCard log={selectedReportAuditLog} />
            </div>
            <div className="p-4 border-t bg-muted/10 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => handleDownloadAuditLogPdf(selectedReportAuditLog, true)}
                disabled={exportingAuditPdf}
                className="px-4 py-2 bg-sky-600 text-white rounded-xl text-xs font-bold hover:bg-sky-700 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {exportingAuditPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>Download Final Audit Report PDF</span>
              </button>
              {(() => {
                const targetEntityId =
                  selectedReportAuditLog.details?.submissionId ||
                  selectedReportAuditLog.details?.registerId ||
                  selectedReportAuditLog.entityId;
                const canOpenLifecycle = Boolean(
                  targetEntityId && reportEntityOptions.some(opt => opt.id === targetEntityId)
                );
                if (!canOpenLifecycle || selectedAuditEntityId === targetEntityId) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAuditEntityId(String(targetEntityId));
                      setSelectedReportAuditLog(null);
                    }}
                    className="px-4 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:opacity-90 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>View Full Lifecycle for This Report</span>
                  </button>
                );
              })()}
              <button
                type="button"
                onClick={() => setSelectedReportAuditLog(null)}
                className="px-5 py-2 border rounded-xl text-xs font-bold hover:bg-accent whitespace-nowrap shrink-0"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {auditModalSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-card w-full max-w-5xl max-h-[90vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden">
            <div className="p-5 border-b flex items-center justify-between bg-muted/20">
              <div className="flex items-center gap-3">
                <BrandLogo area="reports" size="md" />
                <div>
                  <h3 className="text-lg font-bold text-foreground">
                    Report-Wise Final Audit Report
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {normalizeSyMetricText(auditModalSummary.entityTitle)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAuditModalSummary(null)}
                className="p-2 hover:bg-accent rounded-full transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              <AuditLifecyclePanel
                summary={auditModalSummary}
                compact
                title="Report-Wise Final Audit Report (Changes & Activities)"
              />
            </div>
            <div className="p-4 border-t bg-muted/10 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAuditModalSummary(null)}
                className="px-5 py-2 border rounded-xl text-xs font-bold hover:bg-accent whitespace-nowrap shrink-0"
              >
                Close
              </button>
              <button
                type="button"
                disabled={exportingAuditPdf}
                onClick={async () => {
                  setExportingAuditPdf(true);
                  try {
                    await generateFinalAuditReportPdf(auditModalSummary, branding);
                    toast.success('Final Audit Report PDF downloaded');
                  } catch (err) {
                    console.error('Failed to download Final Audit Report PDF:', err);
                    toast.error('Failed to download Final Audit Report PDF.');
                  } finally {
                    setExportingAuditPdf(false);
                  }
                }}
                className="px-4 py-2 bg-sky-600 text-white rounded-xl text-xs font-bold hover:bg-sky-700 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {exportingAuditPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <History className="w-3.5 h-3.5" />}
                <span>Final Audit Report PDF</span>
              </button>
              {auditModalSummary.entityType === 'assessment_report' && auditModalSummary.entityId && (
                <>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => downloadIndividualReport(auditModalSummary.entityId, false)}
                    className="px-4 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:opacity-90 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => downloadIndividualReport(auditModalSummary.entityId, true)}
                    className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>Download Document with Final Audit Report</span>
                  </button>
                </>
              )}
              {auditModalSummary.entityType === 'training_register' && auditModalSummary.entityId && (() => {
                const matchedReg = auditRegisters.find(r => r.id === auditModalSummary.entityId);
                if (!matchedReg) return null;
                return (
                  <>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={async () => {
                        setExporting(true);
                        try {
                          await trainingRegisterService.generateTrainingRegisterPDF(matchedReg, branding);
                          toast.success('Training Register PDF downloaded');
                        } finally {
                          setExporting(false);
                        }
                      }}
                      className="px-4 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:opacity-90 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={async () => {
                        setExporting(true);
                        try {
                          await trainingRegisterService.generateTrainingRegisterPDF(matchedReg, branding, {
                            lifecycleSummary: auditModalSummary
                          });
                          toast.success('Document with Final Audit Report downloaded');
                        } finally {
                          setExporting(false);
                        }
                      }}
                      className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap shrink-0"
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

      {(exporting || auditModalLoading) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-[2px]">
          <div className="bg-card p-6 rounded-2xl border shadow-2xl flex flex-col items-center gap-4">
            <Loader2 className="w-10 h-10 text-primary animate-spin" />
            <p className="font-bold text-lg">{auditModalLoading ? 'Loading Audit Report...' : 'Generating Report...'}</p>
            <p className="text-sm text-muted-foreground">This may take a few moments depending on data size.</p>
          </div>
        </div>
      )}
    </div>
  );
}
