import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import ReleaseCard from '@/components/releases/ReleaseCard';
import Header from '@/components/common/Header';
import Footer from '@/components/common/Footer';

const ReleasesPage = () => {
  const [release, setRelease] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    // Fetch release data from the API
    fetch('/api/releases')
      .then((res) => res.json())
      .then((data) => {
        setRelease(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Error fetching release data:', err);
        setLoading(false);
      });
  }, []);

  if (loading) {
    return <div>Loading release information...</div>;
  }

  if (!release) {
    return <div>No release data available.</div>;
  }

  return (
    <div style={{ padding: '2rem' }}>
      <Header title="Release Dashboard" />
      <main>
        <ReleaseCard release={release} />
      </main>
      <Footer />
    </div>
  );
};

export default ReleasesPage;