import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FileSpreadsheet, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PaginationControls } from '@/components/PaginationControls';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  applyImportBatchExactMatches,
  fetchImportBatches,
  importAllotmentReport,
} from '@/services/adminApi';
import { ApiError } from '@/services/api';
import type { IpoDto, RegistrarCode } from '@/types';
import { formatDateTime } from '@/utils/format';

interface AllotmentImportTabProps {
  selectedIpoId: string;
  ipos: IpoDto[];
  onBatchProcessed?: () => void;
}

export function AllotmentImportTab({
  selectedIpoId,
  ipos,
  onBatchProcessed,
}: AllotmentImportTabProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadIpoId, setUploadIpoId] = useState<string>(
    selectedIpoId !== 'ALL' ? selectedIpoId : ipos[0]?.id ?? '',
  );
  const [sourceRegistrar, setSourceRegistrar] = useState<RegistrarCode>('KFINTECH');
  const [applyMode, setApplyMode] = useState<'PREVIEW' | 'APPLY_EXACT_MATCHES'>('PREVIEW');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [page, setPage] = useState(1);

  const effectiveUploadIpoId =
    selectedIpoId !== 'ALL' ? selectedIpoId : uploadIpoId || ipos[0]?.id || '';

  const batchesQuery = useQuery({
    queryKey: [
      'admin',
      'allotment',
      'batches',
      { page, ipoId: selectedIpoId !== 'ALL' ? selectedIpoId : undefined },
    ],
    queryFn: () =>
      fetchImportBatches({
        page,
        limit: 10,
        ipoId: selectedIpoId !== 'ALL' ? selectedIpoId : undefined,
      }),
  });

  const importMutation = useMutation({
    mutationFn: importAllotmentReport,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'allotment'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'applications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      toast.success(
        `Processed ${res.batch.summary.totalRows} row(s): ${res.batch.summary.exactMatches} exact PAN match(es), ${res.batch.summary.appliedCount} applied, ${res.batch.summary.pendingReviewCount} pending review.`,
      );
      onBatchProcessed?.();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to import allotment report');
    },
  });

  const applyBatchMutation = useMutation({
    mutationFn: applyImportBatchExactMatches,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'allotment'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'applications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      toast.success(`Applied ${res.appliedCount} verified exact-PAN match(es).`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to apply batch matches');
    },
  });

  const handleUpload = () => {
    if (!effectiveUploadIpoId) {
      toast.error('Select a target IPO first.');
      return;
    }
    if (!selectedFile) {
      toast.error('Choose a .csv or .xlsx allotment report file.');
      return;
    }
    importMutation.mutate({
      ipoId: effectiveUploadIpoId,
      sourceRegistrar,
      applyMode,
      file: selectedFile,
    });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Import Official Registrar Report (CSV / XLSX)</CardTitle>
          <CardDescription>
            Official CSV/XLSX reports are parsed strictly in-memory without writing raw PANs to logs
            or import batch records. Ambiguous, conflicting, or non-exact matches stay queued for
            administrator confirmation.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label>Target IPO</Label>
            <Select
              value={effectiveUploadIpoId}
              disabled={selectedIpoId !== 'ALL'}
              onValueChange={setUploadIpoId}
            >
              <SelectTrigger aria-label="Target IPO">
                <SelectValue placeholder="Choose IPO..." />
              </SelectTrigger>
              <SelectContent>
                {ipos.map((ipo) => (
                  <SelectItem key={ipo.id} value={ipo.id}>
                    {ipo.ipoName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Source Registrar</Label>
            <Select
              value={sourceRegistrar}
              onValueChange={(v: RegistrarCode) => setSourceRegistrar(v)}
            >
              <SelectTrigger aria-label="Source Registrar">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="KFINTECH">KFin Technologies</SelectItem>
                <SelectItem value="LINKINTIME">MUFG Intime (Link Intime)</SelectItem>
                <SelectItem value="BIGSHARE">Bigshare Services</SelectItem>
                <SelectItem value="CAMEO">Cameo Corporate</SelectItem>
                <SelectItem value="SKYLINE">Skyline Financial</SelectItem>
                <SelectItem value="MOCK_REGISTRAR">Local Mock Registrar</SelectItem>
                <SelectItem value="NONE">Other / Broker Report</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Processing Mode</Label>
            <Select
              value={applyMode}
              onValueChange={(v: 'PREVIEW' | 'APPLY_EXACT_MATCHES') => setApplyMode(v)}
            >
              <SelectTrigger aria-label="Processing Mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PREVIEW">Preview &amp; Stage Matches Only</SelectItem>
                <SelectItem value="APPLY_EXACT_MATCHES">
                  Auto-Apply Exact PAN Matches
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="allotment-report-file">Report File (.csv / .xlsx, max 2 MB)</Label>
            <Input
              ref={fileInputRef}
              id="allotment-report-file"
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <div className="flex items-center justify-between md:col-span-2 lg:col-span-4">
            <span className="text-xs text-muted-foreground">
              Expected headers: PAN (or Applicant Name + UPI), Status (Allotted / Not Allotted),
              optional Allotted Shares &amp; Reference No.
            </span>
            <Button
              type="button"
              disabled={!selectedFile || importMutation.isPending}
              onClick={handleUpload}
            >
              <Upload className="h-4 w-4" />
              <span>{importMutation.isPending ? 'Processing...' : 'Upload & Match Report'}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Import Batches</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {batchesQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message={
                  batchesQuery.error instanceof Error
                    ? batchesQuery.error.message
                    : 'Unable to load import batches.'
                }
                onRetry={() => void batchesQuery.refetch()}
              />
            </div>
          ) : batchesQuery.isLoading ? (
            <TableSkeleton rows={4} columns={6} />
          ) : !batchesQuery.data || batchesQuery.data.items.length === 0 ? (
            <EmptyState
              icon={FileSpreadsheet}
              title="No report imports yet"
              description="Upload an official CSV or XLSX allotment export above to match applicants cleanly."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>File &amp; IPO</TableHead>
                    <TableHead>Registrar</TableHead>
                    <TableHead>Match Summary</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Imported At</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {batchesQuery.data.items.map((batch) => (
                    <TableRow key={batch.id}>
                      <TableCell>
                        <div className="font-medium text-foreground">{batch.fileName}</div>
                        <div className="text-xs text-muted-foreground">
                          {batch.ipo?.ipoName ?? '—'} &middot; {batch.fileType}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-foreground">
                        {batch.sourceRegistrar}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        Total {batch.summary.totalRows} · Exact {batch.summary.exactMatches} ·
                        Applied {batch.summary.appliedCount} · Review{' '}
                        {batch.summary.pendingReviewCount} · Unmatched{' '}
                        {batch.summary.unmatchedCount}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            batch.status === 'APPLIED'
                              ? 'success'
                              : batch.status === 'PARTIAL_REVIEW'
                                ? 'warning'
                                : 'primary'
                          }
                        >
                          {batch.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(batch.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        {batch.status === 'PREVIEWED' || batch.summary.pendingReviewCount > 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={applyBatchMutation.isPending}
                            onClick={() => applyBatchMutation.mutate(batch.id)}
                          >
                            <Check className="h-3.5 w-3.5 text-[var(--status-success)]" />
                            <span>Apply Exact Matches</span>
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">Complete</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationControls
                pagination={batchesQuery.data.pagination}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
