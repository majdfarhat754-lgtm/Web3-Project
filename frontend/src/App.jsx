import React, { useState, useEffect, useRef } from 'react';
import ReceiptModal from './ReceiptModal.jsx';
import TestDriveSchedule from './TestDriveSchedule.jsx';

const API_BASE = 'http://127.0.0.1:8000';

const readJsonResponse = async (response, endpoint) => {
  const body = await response.text();
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    const isHtml =
      response.headers.get('content-type')?.includes('text/html') ||
      body.trimStart().startsWith('<');
    const detail = isHtml
      ? 'the server returned an HTML error page; check the Django console for its traceback'
      : 'the server returned an invalid JSON response';
    throw new Error(`${endpoint} returned HTTP ${response.status}: ${detail}.`);
  }
};

const initialFilters = {
  status: 'AVAILABLE', query: '', model: '', min: '', max: '', sort: '',
};

const fieldStyle = 'mt-1.5 w-full min-w-0 h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none';

export default function App() {
  const [cars, setCars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(initialFilters);
  const updateFilter = ({ target: { name, value } }) =>
    setFilters((previous) => ({ ...previous, [name]: value }));
  const clearFilters = () => setFilters({ ...initialFilters, status: 'ALL' });
  const collectionRef = useRef(null);

  const [selectedCar, setSelectedCar] = useState(null);
  const [actionType, setActionType] = useState(null);
  const [paperworkError, setPaperworkError] = useState('');
  const [isSubmittingPaperwork, setIsSubmittingPaperwork] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [paperworkForm, setPaperworkForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    licenseOrId: '',
    address: '',
    paymentMethod: 'Bank Transfer',
    rentalDays: 3,
    pickupDate: '',
    agreedToTerms: false,
  });

  const [testDriveForm, setTestDriveForm] = useState({
    carId: '',
    fullName: '',
    phone: '',
    email: '',
    address: '',
    preferredDate: '',
    preferredTime: '10:00 AM',
  });
  const [testDriveSuccess, setTestDriveSuccess] = useState(false);
  const [testDriveRefresh, setTestDriveRefresh] = useState(0);

  const fetchCars = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE}/api/cars/`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      console.log('Django /api/cars/ response:', data);
      const list = Array.isArray(data) ? data : data.results || [];
      setCars(list);
      setError('');
    } catch (err) {
      console.error('Fetch error:', err);
      setError(
        `Could not load cars from ${API_BASE}/api/cars/ (${err.message}). Make sure Django is running and CORS is enabled.`
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCars();
  }, []);

  const getCarImage = (car) => {
    const raw = car.image_url || car.image || car.photo || '';
    if (!raw) return '/cars/placeholder.jpg';
    if (raw.startsWith('http') || raw.startsWith('/cars/')) return raw;
    return `${API_BASE}${raw.startsWith('/') ? '' : '/'}${raw}`;
  };

  const scrollToCollection = () => {
    collectionRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const openModal = (car, type) => {
    setSelectedCar(car);
    setActionType(type);
    setPaperworkError('');
    setPaperworkForm({
      fullName: '',
      phone: '',
      email: '',
      licenseOrId: '',
      address: '',
      paymentMethod: 'Bank Transfer',
      rentalDays: 3,
      pickupDate: '',
      agreedToTerms: false,
    });
  };

  const closeModal = () => {
    setSelectedCar(null);
    setActionType(null);
  };

  const getOrCreateCustomer = async () => {
    const lookupEndpoint = '/api/lookup_customer/';
    const lookupResponse = await fetch(
      `${API_BASE}${lookupEndpoint}?email=${encodeURIComponent(paperworkForm.email.trim())}`
    );
    const lookupData = await readJsonResponse(lookupResponse, lookupEndpoint);
    if (lookupResponse.ok) return lookupData;
    if (lookupResponse.status !== 404) {
      throw new Error(
        `${lookupEndpoint} failed (HTTP ${lookupResponse.status}): ${JSON.stringify(lookupData)}`
      );
    }

    const nameParts = paperworkForm.fullName.trim().split(/\s+/);
    const customerEndpoint = '/api/customers/';
    const customerResponse = await fetch(`${API_BASE}${customerEndpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        first_name: nameParts[0],
        last_name: nameParts.slice(1).join(' ') || nameParts[0],
        phone: paperworkForm.phone,
        email: paperworkForm.email.trim(),
        address: paperworkForm.address,
      }),
    });
    const customer = await readJsonResponse(customerResponse, customerEndpoint);
    if (!customerResponse.ok) {
      throw new Error(
        `${customerEndpoint} failed (HTTP ${customerResponse.status}): ${JSON.stringify(customer)}`
      );
    }
    return customer;
  };

  const handlePaperworkSubmit = async (e) => {
    e.preventDefault();
    setPaperworkError('');
    setIsSubmittingPaperwork(true);

    try {
      const customer = await getOrCreateCustomer();
      const isSale = actionType === 'BUY';
      const transactionData = {
        car: selectedCar.vin,
        customer: customer.customer_id,
        payment_method: paperworkForm.paymentMethod,
      };
      if (!isSale) {
        const startDate = new Date(`${paperworkForm.pickupDate}T00:00:00Z`);
        const endDate = new Date(startDate);
        endDate.setUTCDate(endDate.getUTCDate() + Number(paperworkForm.rentalDays));
        transactionData.start_date = paperworkForm.pickupDate;
        transactionData.end_date = endDate.toISOString().slice(0, 10);
      }

      const transactionEndpoint = `/api/${isSale ? 'sales' : 'rentals'}/`;
      const res = await fetch(`${API_BASE}${transactionEndpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(transactionData),
      });
      const responseData = await readJsonResponse(res, transactionEndpoint);
      if (!res.ok) {
        throw new Error(
          `${transactionEndpoint} failed (HTTP ${res.status}): ${JSON.stringify(responseData)}`
        );
      }
      setCars((prev) => prev.map((car) => (
        car.vin === selectedCar.vin
          ? { ...car, status: isSale ? 'sold' : 'rented' }
          : car
      )));
      setSelectedCar(null);
      setActionType(null);
      setReceipt(responseData);
    } catch (err) {
      console.error('Transaction submission failed:', err);
      setPaperworkError(`Could not complete the transaction. ${err.message}`);
    } finally {
      setIsSubmittingPaperwork(false);
    }
  };

  const handleTestDriveSubmit = async (e) => {
    e.preventDefault();
    try {
      const lookupEndpoint = '/api/lookup_customer/';
      const lookupResponse = await fetch(
        `${API_BASE}${lookupEndpoint}?email=${encodeURIComponent(testDriveForm.email.trim())}`
      );
      const lookupData = await readJsonResponse(lookupResponse, lookupEndpoint);
      let customer = lookupData;

      if (lookupResponse.status === 404) {
        const nameParts = testDriveForm.fullName.trim().split(/\s+/);
        const customerEndpoint = '/api/customers/';
        const customerResponse = await fetch(`${API_BASE}${customerEndpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            first_name: nameParts[0],
            last_name: nameParts.slice(1).join(' ') || nameParts[0],
            phone: testDriveForm.phone,
            email: testDriveForm.email.trim(),
            address: testDriveForm.address.trim(),
          }),
        });
        customer = await readJsonResponse(customerResponse, customerEndpoint);
        if (!customerResponse.ok) {
          throw new Error(
            `${customerEndpoint} failed (HTTP ${customerResponse.status}): ${JSON.stringify(customer)}`
          );
        }
      } else if (!lookupResponse.ok) {
        throw new Error(
          `${lookupEndpoint} failed (HTTP ${lookupResponse.status}): ${JSON.stringify(lookupData)}`
        );
      }

      const [clockTime, meridiem] = testDriveForm.preferredTime.split(' ');
      let [hours, minutes] = clockTime.split(':').map(Number);
      if (meridiem === 'PM' && hours !== 12) hours += 12;
      if (meridiem === 'AM' && hours === 12) hours = 0;
      const driveDate = `${testDriveForm.preferredDate}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`;

      const endpoint = '/api/test-drives/';
      const response = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          car: testDriveForm.carId,
          customer: customer.customer_id,
          drive_date: driveDate,
        }),
      });
      const data = await readJsonResponse(response, endpoint);
      if (!response.ok) {
        throw new Error(`${endpoint} failed (HTTP ${response.status}): ${JSON.stringify(data)}`);
      }

      setTestDriveSuccess(true);
      setTestDriveForm({
        carId: '',
        fullName: '',
        phone: '',
        email: '',
        address: '',
        preferredDate: '',
        preferredTime: '10:00 AM',
      });
      setTestDriveRefresh((value) => value + 1);
      setTimeout(() => setTestDriveSuccess(false), 4000);
    } catch (err) {
      console.error('Test drive submission failed:', err);
      window.alert(`Could not schedule the test drive. ${err.message}`);
    }
  };

  const { status, query, model, min, max, sort } = filters;
  const models = [...new Set(cars.map((car) => car.model))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  const priceError = Number(min) < 0 || Number(max) < 0
    ? 'Prices must be zero or higher.'
    : min !== '' && max !== '' && Number(min) > Number(max)
      ? 'Minimum price must be less than or equal to maximum price.'
      : '';
  const terms = query.trim().toLowerCase().split(/\s+/);
  const filteredCars = priceError ? [] : cars.filter((car) => {
    if (status !== 'ALL' && car.status.toUpperCase() !== status) return false;
    if (model && car.model !== model) return false;
    if (min !== '' && Number(car.price) < Number(min)) return false;
    if (max !== '' && Number(car.price) > Number(max)) return false;
    const details = [car.model, car.year, car.color].join(' ').toLowerCase();
    return terms.every((term) => details.includes(term));
  });

  if (sort) {
    const direction = sort.endsWith('desc') ? -1 : 1;
    filteredCars.sort((a, b) => direction * (sort.startsWith('price')
      ? Number(a.price) - Number(b.price)
      : a.model.localeCompare(b.model, undefined, { numeric: true })));
  }

  const availableCars = cars.filter(
    (c) => String(c.status || '').toUpperCase() === 'AVAILABLE'
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
      {/* 1. WELCOME HERO SEGMENT */}
      <header className="bg-slate-950 text-white">
        <div className="max-w-6xl mx-auto px-6 py-24 text-center flex flex-col items-center">
          <span className="text-xs font-semibold uppercase tracking-widest text-blue-400 mb-3">
            AutoDrive Dealership
          </span>
          <h1 className="text-4xl md:text-5xl font-bold text-white max-w-2xl leading-tight">
            Find the Right Car to Own or Drive Today
          </h1>
          <p className="mt-4 text-slate-300 max-w-xl">
            Explore our live dealership inventory, complete purchase or rental paperwork online, or book a test drive.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <button
              onClick={scrollToCollection}
              className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-7 py-3.5 rounded-xl transition cursor-pointer"
            >
              Explore Collection
            </button>
            <a
              href="#test-drive"
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium px-7 py-3.5 rounded-xl transition"
            >
              Register Test Drive
            </a>
          </div>
        </div>
      </header>

      {/* 2. CAR COLLECTION FROM DATABASE */}
      <main ref={collectionRef} className="max-w-6xl mx-auto px-6 py-16">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Our Vehicle Collection</h2>
            <p className="text-sm text-slate-600 mt-1">
              <span aria-live="polite">
                {!loading && !error && !priceError && `Showing ${filteredCars.length} of ${cars.length} vehicles`}
              </span>
            </p>
          </div>
          <select
            aria-label="Availability"
            name="status"
            value={status}
            onChange={updateFilter}
            className="bg-slate-900 text-white text-sm font-medium px-4 py-2.5 rounded-lg"
          >
            <option value="AVAILABLE">Available Stock</option>
            <option value="ALL">All Vehicles</option>
            <option value="SOLD">Sold</option>
            <option value="RENTED">Rented</option>
          </select>
        </div>

        <section aria-label="Inventory filters" className="mb-7 rounded-2xl border border-slate-200 bg-white p-5 text-sm font-medium text-slate-700">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-12">
            <label className="col-span-2 lg:col-span-3">
              Search vehicles
              <input type="search" name="query" value={query} onChange={updateFilter}
                placeholder="Model, year or color" className={fieldStyle} />
            </label>
            <label className="col-span-2 lg:col-span-2">
              Model
              <select name="model" value={model} onChange={updateFilter} className={fieldStyle}>
                <option value="">All models</option>
                {models.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            {['min', 'max'].map((bound) => (
              <label key={bound} className="lg:col-span-2">
                {bound === 'min' ? 'Min price ($)' : 'Max price ($)'}
                <input type="number" min="0" step="0.01" name={bound} value={filters[bound]}
                  onChange={updateFilter} placeholder="Any" className={fieldStyle}
                  aria-invalid={!!priceError} aria-describedby={priceError ? 'price-error' : undefined} />
              </label>
            ))}
            <label className="col-span-2 lg:col-span-3">
              Sort by
              <select name="sort" value={sort} onChange={updateFilter} className={fieldStyle}>
                <option value="">Default order</option>
                <option value="price-asc">Price: low to high</option>
                <option value="price-desc">Price: high to low</option>
                <option value="model-asc">Model: A to Z</option>
                <option value="model-desc">Model: Z to A</option>
              </select>
            </label>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-xs font-normal text-slate-500">Prices are purchase prices in USD.</span>
            <button type="button" onClick={clearFilters} className="shrink-0 text-blue-600 hover:underline cursor-pointer">
              Clear all filters
            </button>
          </div>
          {priceError && <p id="price-error" role="alert" className="mt-3 text-red-700">{priceError}</p>}
        </section>

        {loading && (
          <p className="text-center text-slate-500 py-12">Loading vehicles from database...</p>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl text-sm mb-6">
            {error}
          </div>
        )}

        {!loading && !error && !priceError && filteredCars.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-600">
            No vehicles match your search. Try changing or clearing your filters.
          </div>
        )}

        {!loading && !error && filteredCars.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCars.map((car) => {
              const statusUpper = String(car.status || 'AVAILABLE').toUpperCase();
              const isAvailable = statusUpper === 'AVAILABLE';

              return (
                <div
                  key={car.vin}
                  className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="relative aspect-[16/10] bg-slate-100">
                      <img
                        src={getCarImage(car)}
                        alt={`${car.year} ${car.make} ${car.model}`}
                        className="w-full h-full object-cover"
                      />
                      <span
                        className={`absolute top-3 left-3 text-xs font-bold px-3 py-1 rounded-full ${
                          isAvailable
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-800 text-white'
                        }`}
                      >
                        {statusUpper}
                      </span>
                      {car.condition && (
                        <span className="absolute top-3 right-3 text-xs font-bold px-2.5 py-1 rounded-md bg-white/90 text-slate-700 uppercase">
                          {car.condition}
                        </span>
                      )}
                    </div>

                    <div className="p-6 text-center">
                      <h3 className="text-xl font-bold text-slate-900">
                        {car.year} {car.make} {car.model}
                      </h3>
                      <p className="text-xs text-slate-400 mt-1">VIN: {car.vin}</p>

                      <div className="space-y-1.5 text-sm text-slate-700 border-t border-slate-100 mt-4 pt-4">
                        <p>
                          <strong className="text-slate-900">Color:</strong> {car.color}
                        </p>
                        <p>
                          <strong className="text-slate-900">Mileage:</strong>{' '}
                          {Number(car.mileage).toLocaleString()} km
                        </p>
                        <p>
                          <strong className="text-slate-900">Buy Price:</strong> $
                          {Number(car.price || 0).toLocaleString()}
                        </p>
                        <p>
                          <strong className="text-slate-900">Rent Rate:</strong> $
                          {Number(car.rent_price_per_day || 0).toLocaleString()} / day
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 px-6 pb-6">
                    <button
                      disabled={!isAvailable}
                      onClick={() => openModal(car, 'BUY')}
                      className="bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-sm font-medium py-2.5 rounded-lg transition cursor-pointer disabled:cursor-not-allowed"
                    >
                      Buy Car
                    </button>
                    <button
                      disabled={!isAvailable}
                      onClick={() => openModal(car, 'RENT')}
                      className="bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white text-sm font-medium py-2.5 rounded-lg transition cursor-pointer disabled:cursor-not-allowed"
                    >
                      Rent Car
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* 3. TEST DRIVE REGISTRATION SECTION */}
      <section id="test-drive" className="bg-white border-t border-slate-200 py-16">
        <div className="max-w-3xl mx-auto px-6">
          <div className="text-center mb-8">
            <h2 className="text-2xl md:text-3xl font-bold text-slate-900">
              Register for a Test Drive
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              Choose an available car from our inventory and book your time slot.
            </p>
          </div>

          {testDriveSuccess ? (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl p-6 text-center font-semibold">
              Test Drive Registered! We will contact you shortly to confirm.
            </div>
          ) : (
            <form
              onSubmit={handleTestDriveSubmit}
              className="bg-slate-50 border border-slate-200 rounded-2xl p-6 md:p-8 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Vehicle
                  </label>
                  <select
                    required
                    value={testDriveForm.carId}
                    onChange={(e) => setTestDriveForm({ ...testDriveForm, carId: e.target.value })}
                    className="w-full bg-white border border-slate-300 text-slate-900 rounded-lg px-3.5 py-2.5 text-sm"
                  >
                    <option value="">-- Select an available car --</option>
                    {availableCars.map((car) => (
                      <option key={car.vin} value={car.vin}>
                        {car.year} {car.make} {car.model} ({car.color})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={testDriveForm.fullName}
                    onChange={(e) => setTestDriveForm({ ...testDriveForm, fullName: e.target.value })}
                    className="w-full bg-white border border-slate-300 text-slate-900 rounded-lg px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Phone
                  </label>
                  <input
                    type="tel"
                    required
                    value={testDriveForm.phone}
                    onChange={(e) => setTestDriveForm({ ...testDriveForm, phone: e.target.value })}
                    className="w-full bg-white border border-slate-300 text-slate-900 rounded-lg px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={testDriveForm.email}
                    onChange={(e) => setTestDriveForm({ ...testDriveForm, email: e.target.value })}
                    className="w-full bg-white border border-slate-300 text-slate-900 rounded-lg px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Address
                  </label>
                  <input
                    type="text"
                    required
                    value={testDriveForm.address}
                    onChange={(e) => setTestDriveForm({ ...testDriveForm, address: e.target.value })}
                    className="w-full bg-white border border-slate-300 text-slate-900 rounded-lg px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Preferred Date
                  </label>
                  <input
                    type="date"
                    required
                    min={new Date().toISOString().slice(0, 10)}
                    value={testDriveForm.preferredDate}
                    onChange={(e) =>
                      setTestDriveForm({ ...testDriveForm, preferredDate: e.target.value })
                    }
                    className="w-full bg-white border border-slate-300 text-slate-900 rounded-lg px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Preferred Time
                  </label>
                  <select
                    required
                    value={testDriveForm.preferredTime}
                    onChange={(e) =>
                      setTestDriveForm({ ...testDriveForm, preferredTime: e.target.value })
                    }
                    className="w-full bg-white border border-slate-300 text-slate-900 rounded-lg px-3.5 py-2.5 text-sm"
                  >
                    {['09:00 AM', '10:00 AM', '11:00 AM', '12:00 PM', '01:00 PM', '02:00 PM', '03:00 PM', '04:00 PM', '05:00 PM'].map((time) => (
                      <option key={time} value={time}>{time}</option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium py-3 rounded-xl transition cursor-pointer"
              >
                Confirm Test Drive Booking
              </button>
            </form>
          )}
        </div>
        <div className="mt-12">
          <TestDriveSchedule key={testDriveRefresh} />
        </div>
      </section>

      {/* 4. PURCHASE / RENTAL PAPERWORK MODAL */}
      {selectedCar && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-2xl max-w-lg w-full p-6 md:p-8 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-start border-b border-slate-100 pb-4 mb-5">
              <div>
                <span className="text-xs font-bold uppercase text-blue-600">
                  {actionType === 'BUY' ? 'Purchase Paperwork' : 'Rental Agreement'}
                </span>
                <h3 className="text-xl font-bold text-slate-900 mt-0.5">
                  {selectedCar.year} {selectedCar.make} {selectedCar.model}
                </h3>
              </div>
              <button
                onClick={closeModal}
                className="text-slate-400 hover:text-slate-700 text-xl font-bold cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 mb-5 text-sm text-slate-700">
              {actionType === 'BUY' ? (
                <strong>Purchase Price: ${Number(selectedCar.price || 0).toLocaleString()}</strong>
              ) : (
                <strong>
                  Rental Total: $
                  {(
                    Number(selectedCar.rent_price_per_day || 0) *
                    Number(paperworkForm.rentalDays || 0)
                  ).toLocaleString()}
                  {' '}({paperworkForm.rentalDays} days)
                </strong>
              )}
            </div>

            <form onSubmit={handlePaperworkSubmit} className="space-y-4">
                {paperworkError && (
                  <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm">
                    {paperworkError}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Full Legal Name
                  </label>
                  <input
                    type="text"
                    required
                    value={paperworkForm.fullName}
                    onChange={(e) => setPaperworkForm({ ...paperworkForm, fullName: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      ID / License #
                    </label>
                    <input
                      type="text"
                      required
                      value={paperworkForm.licenseOrId}
                      onChange={(e) =>
                        setPaperworkForm({ ...paperworkForm, licenseOrId: e.target.value })
                      }
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Email
                    </label>
                    <input
                      type="email"
                      required
                      value={paperworkForm.email}
                      onChange={(e) => setPaperworkForm({ ...paperworkForm, email: e.target.value })}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Phone
                    </label>
                    <input
                      type="tel"
                      required
                      value={paperworkForm.phone}
                      onChange={(e) => setPaperworkForm({ ...paperworkForm, phone: e.target.value })}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Address
                  </label>
                  <input
                    type="text"
                    required
                    value={paperworkForm.address}
                    onChange={(e) => setPaperworkForm({ ...paperworkForm, address: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                {actionType === 'BUY' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Payment Method
                    </label>
                    <select
                      value={paperworkForm.paymentMethod}
                      onChange={(e) =>
                        setPaperworkForm({ ...paperworkForm, paymentMethod: e.target.value })
                      }
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      <option>Bank Transfer</option>
                      <option>Cash at Dealership</option>
                      <option>Dealership Financing</option>
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                        Pickup Date
                      </label>
                      <input
                        type="date"
                        required
                        value={paperworkForm.pickupDate}
                        onChange={(e) =>
                          setPaperworkForm({ ...paperworkForm, pickupDate: e.target.value })
                        }
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                        Days
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={paperworkForm.rentalDays}
                        onChange={(e) =>
                          setPaperworkForm({ ...paperworkForm, rentalDays: Number(e.target.value) })
                        }
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                        Payment Method
                      </label>
                      <select
                        value={paperworkForm.paymentMethod}
                        onChange={(e) =>
                          setPaperworkForm({ ...paperworkForm, paymentMethod: e.target.value })
                        }
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                      >
                        <option>Bank Transfer</option>
                        <option>Cash at Dealership</option>
                        <option>Credit Card</option>
                      </select>
                    </div>
                  </div>
                )}
                <label className="flex items-start gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    required
                    checked={paperworkForm.agreedToTerms}
                    onChange={(e) =>
                      setPaperworkForm({ ...paperworkForm, agreedToTerms: e.target.checked })
                    }
                    className="mt-0.5"
                  />
                  <span>I confirm my details are accurate and agree to the dealership terms.</span>
                </label>
                <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="px-4 py-2 text-sm text-slate-600 cursor-pointer">
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingPaperwork}
                    className="bg-blue-600 hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60 text-white text-sm font-medium px-5 py-2.5 rounded-lg cursor-pointer"
                  >
                    {isSubmittingPaperwork ? 'Submitting...' : 'Submit Paperwork'}
                  </button>
                </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}