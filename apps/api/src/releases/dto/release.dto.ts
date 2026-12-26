export interface ReleaseDto {
  version: string;
  commitSha: string;
  buildTime: string;
  environment: string;
  testResults: {
    coverage: number;
    mutationScore: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  deploymentInfo: {
    deploymentId: string;
    deployedAt: string;
    status: 'passed' | 'failed' | 'pending';
    rollbackHistory: Array<{
      version: string;
      rolledBackAt: string;
      reason: string;
    }>;
  };
  approvals: {
    approvedBy: string;
    approvedAt: string;
  };
  status: 'passed' | 'failed' | 'pending' | 'blocked' | 'not tested';
}