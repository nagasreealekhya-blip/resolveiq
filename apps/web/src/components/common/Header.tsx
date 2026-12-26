import Link from 'next/link';

const Header: React.FC<{ title?: string }> = ({ title = 'ResolveIQ' }) => (
  <header className="bg-white shadow">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div className="flex justify-between h-16">
        <div className="flex">
          <Link href="/" className="text-xl font-bold text-gray-900">
            {title}
          </Link>
        </div>
        <nav className="flex items-center space-x-4">
          {/* Add navigation links as needed */}
        </nav>
      </div>
    </div>
  </header>
);

export default Header;