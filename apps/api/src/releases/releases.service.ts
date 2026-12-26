import { Injectable } from '@nestjs/common';
import { ReleaseDto } from './dto/release.dto';

@Injectable()
export class ReleasesService {
  /**
   * Returns a list of releases, optionally filtered by status.
   * In a real implementation this would query a persistence layer.
   */
  async findAll(status?: string): Promise<ReleaseDto[]> {
    // Mock data - in a real app this would be dynamic
    const mockRelease: ReleaseDto = {
      version: '1.0.0',
      commitSha: 'a1b2c3d4e5f67890',
      buildTime: new Date().toISOString(),
      environment: 'staging',
      testResults: {
        coverage: 85,
        mutationScore: 78,
        passed: 120,
        failed: 5,
        skipped: 3,
      },
      deploymentInfo: {
        deploymentId: 'dep-20261226-001',
        deployedAt: new Date().toISOString(),
        status: 'passed',
        rollbackHistory: [],
      },
      approvals: {
        approvedBy: 'alice@example.com',
        approvedAt: new Date().toISOString(),
      },
      status: 'passed',
    };

    if (status) {
      // Simple filter for mock
      return [mockRelease];
    }
    return [mockRelease];
  }

  async findOne(id: string): Promise<ReleaseDto> {
    // In a real implementation we would look up the release by ID.
    // For now return the same mock release regardless of ID.
    return {
      version: '1.0.0',
      commitSha: 'a1b2c3d4e5f67890',
      buildTime: new Date().toISOString(),
      environment: 'staging',
      testResults: {
        coverage: 85,
        mutationScore: 78,
        passed: 120,
        failed: 5,
        skipped: 3,
      },
      deploymentInfo: {
        deploymentId: 'dep-20261226-001',
        deployedAt: new Date().toISOString(),
        status: 'passed',
        rollbackHistory: [],
      },
      approvals: {
        approvedBy: 'alice@example.com',
        approvedAt: new Date().toISOString(),
      },
      status: 'passed',
    };
  }
}