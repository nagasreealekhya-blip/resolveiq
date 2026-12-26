import { ReleaseDto } from '@/api/releases/dto/release.dto';

interface Props {
  release: ReleaseDto;
}

const ReleaseCard: React.FC<Props> = ({ release }) => {
  const {
    version,
    commitSha,
    buildTime,
    environment,
    testResults,
    deploymentInfo,
    approvals,
    status,
  } = release;

  return (
    <section style={{ border: '1px solid #e2e8f0', borderRadius: '8px', padding: '1.5rem' }}>
      <h2 className="text-xl font-semibold mb-2">Release {version}</h2>
      <p className="text-gray-600 mb-4">
        <strong>Commit:</strong> {commitSha}
      </p>
      <p className="text-gray-600 mb-4">
        <strong>Built:</strong> {new Date(buildTime).toLocaleString()}
      </p>
      <p className="text-gray-600 mb-4">
        <strong>Environment:</strong> {environment}
      </p>

      <div className="grid grid-cols-2 gap-4 mb-4">
        <div>
          <p className="font-medium">Test Coverage</p>
          <p className="text-sm text-gray-500">
            Coverage: {testResults.coverage}% | Mutation Score: {testResults.mutationScore}%
          </p>
        </div>
        <div>
          <p className="font-medium">Test Results</p>
          <p className="text-sm text-gray-500">
            Passed: {testResults.passed} | Failed: {testResults.failed} | Skipped: {testResults.skipped}
          </p>
        </div>
      </div>

      <div className="mb-4">
        <p className="font-medium">Deployment Status</p>
        <p className={`px-2 py-1 rounded ${status === 'passed' ? 'bg-green-100 text-green-800' : status === 'failed' ? 'bg-red-100 text-red-800' : 'bg-gray-100 text-gray-800'}`}>
          {status}
        </p>
      </div>

      <div className="mb-4">
        <p className="font-medium">Approved By</p>
        <p className="text-sm text-gray-700">{approvals.approvedBy}</p>
      </div>

      <div>
        <p className="font-medium">Rollback History</p>
        {deploymentInfo.rollbackHistory.length > 0 ? (
          <ul className="list-disc list-inside">
            {deploymentInfo.rollbackHistory.map((item) => (
              <li key={item.version}>
                <strong>{item.version}</strong> rolled back at {item.rolledBackAt} – {item.reason}
              </li>
            ))}
          </ul>
        ) : (
          <p>No rollbacks recorded.</p>
        )}
      </div>
    </section>
  );
};

export default ReleaseCard;