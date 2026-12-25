import React, { useState, useEffect } from 'react';

export default function TestDriveSchedule() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filterDate, setFilterDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/test-drives/', { signal: controller.signal, cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(setBookings)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  // Filter by selected date and customer/car search
  const filteredBookings = bookings.filter((item) => {
    const matchesDate = filterDate ? item.scheduled_date === filterDate : true;
    const matchesSearch =
      item.customer_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.car_name?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesDate && matchesSearch;
  });

  if (failed) return <p role="alert">Could not load the schedule. Please refresh.</p>;
  if (loading) {
    return <div className="p-6 text-gray-500">Loading test drive schedule...</div>;
  }

  return (
    <div className="max-w-6xl mx-auto p-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Test Drive Schedule</h2>
          <p className="text-sm text-gray-500">
            Showing {filteredBookings.length} scheduled appointment(s)
          </p>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap gap-3">
          <input
            type="text"
            placeholder="Search customer or car..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {filterDate && (
            <button
              onClick={() => setFilterDate('')}
              className="px-3 py-2 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg text-gray-700"
            >
              Clear Date
            </button>
          )}
        </div>
      </div>

      {/* Schedule Table */}
      <div className="bg-white shadow-sm border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500 font-semibold">
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Contact</th>
                <th className="py-3 px-4">Vehicle</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-sm">
              {filteredBookings.length === 0 ? (
                <tr>
                  <td colSpan="5" className="py-8 text-center text-gray-500">
                    No test drives found for the selected criteria.
                  </td>
                </tr>
              ) : (
                filteredBookings.map((booking) => (
                  <tr key={booking.id} className="hover:bg-gray-50 transition">
                    <td className="py-3 px-4 font-medium text-gray-900">
                      <div>{booking.scheduled_date}</div>
                      <div className="text-xs text-gray-500">{booking.scheduled_time}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-gray-800">
                      {booking.customer_name}
                    </td>
                    <td className="py-3 px-4 text-gray-600">
                      <div>{booking.customer_phone}</div>
                      <div className="text-xs text-gray-400">{booking.customer_email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium bg-blue-50 text-blue-700">
                        {booking.car_name || `Car #${booking.car}`}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                        {booking.status || 'Scheduled'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
