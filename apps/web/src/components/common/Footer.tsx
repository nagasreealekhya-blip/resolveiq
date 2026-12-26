import Link from 'next/link';

const Footer: React.FC = () => (
  <footer className="bg-gray-100 text-gray-700 py-8">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <p className="text-center">
        © {new Date().getFullYear()} ResolveIQ. All rights reserved.
      </p>
      <nav className="flex justify-center space-x-4 mt-4">
        <Link href="/about" className="hover:text-blue-600">
          About
        </Link>
        <Link href="/contact" className="hover:text-blue-600">
          Contact
        </Link>
      </nav>
    </div>
  </footer>
);

export default Footer;