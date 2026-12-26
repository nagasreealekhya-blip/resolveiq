import { Test, TestingModule } from '@nestjs/testing';
import { ReleasesService } from './releases.service';
import { ReleaseDto } from './dto/release.dto';

describe('ReleasesService', () => {
  let service: ReleasesService;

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

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ReleasesService],
    }).compile();

    service = module.get<ReleasesService>(ReleasesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('findAll should return mock release when no status filter', async () => {
    const result = await service.findAll();
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(mockRelease);
  });

  it('findAll should filter by status', async () => {
    const result = await service.findAll('passed');
    expect(result).toHaveLength(1);
    expect(result[0].status).toBe('passed');
  });

  it('findOne should return mock release for any ID', async () => {
    const result = await service.findOne('any-id');
    expect(result).toEqual(mockRelease);
  });
});