import React, { useState, useEffect, useRef } from 'react';
import ReceiptModal from './ReceiptModal.jsx';
import { AccountMenu } from './Account.jsx';

const API_BASE = '';

function loginFor(car, action) {
  const params = new URLSearchParams({ next: 'checkout', vin: car.vin, action });
  window.location.assign('/login?' + params);
}

async function checkoutSession(car, action) {
  const response = await fetch('/api/checkout/profile/', { cache: 'no-store' });
  if (!response.ok) throw new Error('Could not check your account. Please try again.');
  const session = await response.json();
  if (session.name) return session;
  loginFor(car, action);
  return null;
}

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
  category: '', query: '', model: '', min: '', max: '', sort: '',
};

const fieldStyle = 'mt-1.5 w-full min-w-0 h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none';

export default function App() {
  const [cars, setCars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(initialFilters);
  const updateFilter = ({ target: { name, value } }) =>
    setFilters((previous) => ({ ...previous, [name]: value }));
  const clearFilters = () => setFilters(initialFilters);
  const toggleCategory = (value) => setFilters(previous => {
    const category = previous.category === value ? '' : value;
    // Daily rates and purchase prices use different ranges.
    const changeUnits = (previous.category === 'rent') !== (category === 'rent');
    return { ...previous, category, ...(changeUnits ? { min: '', max: '' } : {}) };
  });
  const collectionRef = useRef(null);

  const [selectedCar, setSelectedCar] = useState(null);
  const [actionType, setActionType] = useState(null);
  const [paperworkError, setPaperworkError] = useState('');
  const [isSubmittingPaperwork, setIsSubmittingPaperwork] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [rentalConfirmation, setRentalConfirmation] = useState('');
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

  const [checkoutNotice, setCheckoutNotice] = useState('');
  const pickup = paperworkForm.pickupDate;
  const rentalEnd = new Date(pickup + 'T00:00:00Z');
  rentalEnd.setUTCDate(rentalEnd.getUTCDate() + Number(paperworkForm.rentalDays));
  const returnDate = Number.isFinite(rentalEnd.getTime()) ? rentalEnd.toISOString().slice(0, 10) : '';
  const dateConflict = actionType === 'RENT' && pickup && returnDate &&
    selectedCar?.booked_dates?.some(range => pickup < range.end && returnDate > range.start);
  const testDrive = actionType === 'BUY';
  const [profile, setProfile] = useState(null);
  const [driveDate, setDriveDate] = useState('');
  const [requested, setRequested] = useState(false);
  const [ownerContact, setOwnerContact] = useState(false);
  const openModal = async (car, type) => {
    setCheckoutNotice('');
    setRentalConfirmation('');
    let session;
    try {
      session = await checkoutSession(car, type);
      if (!session) return;
    } catch (err) {
      setCheckoutNotice(err.message);
      collectionRef.current?.scrollIntoView();
      return;
    }
    setProfile({ name: session.name, email: session.email, today: new Date().toISOString().slice(0, 10) });
    setSelectedCar(car);
    setDriveDate('');
    setRequested(false);
    setActionType(type);
    setPaperworkError('');
    setPaperworkForm({
      fullName: session.name,
      phone: '',
      email: session.email || '',
      licenseOrId: '',
      address: '',
      paymentMethod: 'Bank Transfer',
      rentalDays: 3,
      pickupDate: '',
      agreedToTerms: false,
    });
  };

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/api/cars/`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(data => {
        const list = Array.isArray(data) ? data : data.results || [];
        // Keep any car published while the initial inventory was loading.
        setCars(current => [...current.filter(item => !list.some(car => car.vin === item.vin)), ...list]);
        const params = new URLSearchParams(window.location.search);
        const action = params.get('action');
        if (params.get('next') === 'checkout' && ['BUY', 'RENT'].includes(action) && !controller.signal.aborted) {
          window.history.replaceState(null, '', '/');
          const car = list.find(item => item.vin === params.get('vin'));
          const mode = action === 'BUY' ? 'sale' : 'rent';
          if (car?.status === 'available' && !car.can_manage && [mode, 'both'].includes(car.listing_type)) {
            openModal(car, action);
          } else {
            setCheckoutNotice('This car is no longer available for that transaction.');
            collectionRef.current?.scrollIntoView();
          }
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(`Could not load vehicles (${err.message}). Please refresh.`);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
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

  const onListed = (car) => {
    setCars(previous => [car, ...previous.filter(item => item.vin !== car.vin)]);
    setFilters(initialFilters);
    setError('');
    scrollToCollection();
  };

  const closeModal = () => {
    setSelectedCar(null);
    setActionType(null);
  };

  const getOrCreateCustomer = async (headers) => {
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
      headers,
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
      const session = await checkoutSession(selectedCar, actionType);
      if (!session) return;
      if (profile.email !== session.email) throw new Error('Your account changed. Reopen the car to continue.');
      const { csrf } = session;
      const headers = { 'Content-Type': 'application/json', 'X-CSRFToken': csrf };
      if (testDrive) {
        const response = await fetch('/api/test-drives/', {
          method: 'POST', headers,
          body: JSON.stringify({
            car: selectedCar.vin, phone: paperworkForm.phone,
            drive_date: new Date(driveDate).toISOString(),
            utc_offset: -new Date(driveDate).getTimezoneOffset(),
          }),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.detail || data.drive_date?.[0] || data.phone?.[0] || 'Check the car and preferred time.');
        }
        setOwnerContact((await response.json()).owner_contact_available);
        setRequested(true);
        return;
      }
      const customer = await getOrCreateCustomer(headers);
      const transactionData = {
        car: selectedCar.vin,
        customer: customer.customer_id,
        renter_name: paperworkForm.fullName.trim(),
        renter_phone: paperworkForm.phone.trim(),
        payment_method: paperworkForm.paymentMethod,
        start_date: paperworkForm.pickupDate,
        end_date: returnDate,
      };

      const transactionEndpoint = '/api/rentals/';
      const res = await fetch(`${API_BASE}${transactionEndpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(transactionData),
      });
      if (res.status === 401 || res.status === 403) {
        loginFor(selectedCar, actionType);
        return;
      }
      const responseData = await readJsonResponse(res, transactionEndpoint);
      if (!res.ok) {
        if (responseData.detail) throw new Error(responseData.detail);
        throw new Error(
          `${transactionEndpoint} failed (HTTP ${res.status}): ${JSON.stringify(responseData)}`
        );
      }
      setCars((prev) => prev.map((car) => (
        car.vin === selectedCar.vin
          ? { ...car, booked_dates: [...(car.booked_dates || []),
              { start: transactionData.start_date, end: transactionData.end_date }] }
          : car
      )));
      closeModal();
      if (transactionData.payment_method === 'Credit Card') {
        setReceipt(responseData);
      } else {
        setRentalConfirmation(`Rental confirmed for the ${selectedCar.year} ${selectedCar.make} ${selectedCar.model}.`);
      }
    } catch (err) {
      console.error('Transaction submission failed:', err);
      setPaperworkError(err.message);
    } finally {
      setIsSubmittingPaperwork(false);
    }
  };

  const { category, query, model, min, max, sort } = filters;
  const renting = category === 'rent';
  const priceOf = car => Number(renting ? car.rent_price_per_day : car.price);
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
    if (category && (car.status !== 'available' || ![category, 'both'].includes(car.listing_type))) return false;
    if (model && car.model !== model) return false;
    if (!renting && (min !== '' || max !== '') && car.listing_type === 'rent') return false;
    if (min !== '' && priceOf(car) < Number(min)) return false;
    if (max !== '' && priceOf(car) > Number(max)) return false;
    const details = [car.make, car.model, car.year, car.color].join(' ').toLowerCase();
    return terms.every((term) => details.includes(term));
  });

  if (sort) {
    const direction = sort.endsWith('desc') ? -1 : 1;
    filteredCars.sort((a, b) => {
      if (sort.startsWith('price')) {
        const rentalsLast = renting ? 0 : Number(a.listing_type === 'rent') - Number(b.listing_type === 'rent');
        return rentalsLast || direction * (priceOf(a) - priceOf(b));
      }
      return direction * a.model.localeCompare(b.model, undefined, { numeric: true });
    });
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
      {rentalConfirmation && (
        <div role="status" className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-4 w-11/12 max-w-lg rounded-xl bg-emerald-900 text-white px-5 py-3 shadow-lg">
          <span className="flex-1 text-sm">{rentalConfirmation}</span>
          <button type="button" onClick={() => setRentalConfirmation('')} className="text-white">Dismiss</button>
        </div>
      )}
      {/* 1. WELCOME HERO SEGMENT */}
      <header className="bg-slate-950 text-white">
        <AccountMenu onListed={onListed} onSignedOut={() =>
          setCars(previous => previous.map(car => ({ ...car, can_manage: false })))}
        />
        <div className="max-w-6xl mx-auto px-6 py-24 text-center flex flex-col items-center">
          <span className="text-xs font-semibold uppercase tracking-widest text-blue-400 mb-3">
            AutoDrive Dealership
          </span>
          <h1 className="text-4xl md:text-5xl font-bold text-white max-w-2xl leading-tight">
            Find the Right Car to Own or Drive Today
          </h1>
          <p className="mt-4 text-slate-300 max-w-xl">
            Explore our inventory, request a test drive, or complete your rental paperwork online.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <button
              onClick={scrollToCollection}
              className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-7 py-3.5 rounded-xl transition cursor-pointer"
            >
              Explore Collection
            </button>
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
          <div role="group" aria-label="Listing category" className="vehicle-categories">
            {['rent', 'sale'].map(value => (
              <button type="button" key={value} aria-pressed={category === value}
                onClick={() => toggleCategory(value)}>
                {value === 'rent' ? 'Rent' : 'Buy'}
              </button>
            ))}
          </div>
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
                {bound === 'min' ? 'Min' : 'Max'} {renting ? 'rent ($/day)' : 'price ($)'}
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
            <span className="text-xs font-normal text-slate-500">
              {renting ? 'Prices are daily rental rates in USD.' : 'Price filters use purchase prices in USD.'}
            </span>
            <button type="button" onClick={clearFilters} className="shrink-0 text-blue-600 hover:underline cursor-pointer">
              Clear all filters
            </button>
          </div>
          {priceError && <p id="price-error" role="alert" className="mt-3 text-red-700">{priceError}</p>}
        </section>

        {checkoutNotice && <p role="alert" className="mb-4 text-red-700">{checkoutNotice}</p>}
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
              const canBuy = category !== 'rent' && car.listing_type !== 'rent';
              const canRent = category !== 'sale' && car.listing_type !== 'sale';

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
                        {canBuy && <p>
                          <strong className="text-slate-900">Buy Price:</strong> $
                          {Number(car.price || 0).toLocaleString()}
                        </p>}
                        {canRent && <p>
                          <strong className="text-slate-900">Rent Rate:</strong> $
                          {Number(car.rent_price_per_day || 0).toLocaleString()} / day
                        </p>}
                      </div>
                    </div>
                  </div>

                  {car.can_manage && isAvailable ? (
                    <p className="px-6 pb-6 text-center text-sm font-semibold text-slate-600">
                      Your listing
                    </p>
                  ) : <div className={`grid ${canBuy && canRent ? 'grid-cols-2' : 'grid-cols-1'} gap-3 px-6 pb-6`}>
                    {canBuy && <button
                      disabled={!isAvailable}
                      onClick={() => openModal(car, 'BUY')}
                      className="bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-sm font-medium py-2.5 rounded-lg transition cursor-pointer disabled:cursor-not-allowed"
                    >
                      Buy Car
                    </button>}
                    {canRent && <button
                      disabled={!isAvailable}
                      onClick={() => openModal(car, 'RENT')}
                      className="bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white text-sm font-medium py-2.5 rounded-lg transition cursor-pointer disabled:cursor-not-allowed"
                    >
                      Rent Car
                    </button>}
                  </div>}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Test drive or rental */}
      {selectedCar && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-2xl max-w-lg w-full p-6 md:p-8 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-start border-b border-slate-100 pb-4 mb-5">
              <div>
                <span className="text-xs font-bold uppercase text-blue-600">
                  {testDrive ? 'Request a test drive' : 'Rental Agreement'}
                </span>
                <h3 className="text-xl font-bold text-slate-900 mt-0.5">
                  {selectedCar.year} {selectedCar.make} {selectedCar.model}
                </h3>
              </div>
              <button
                aria-label="Close"
                disabled={isSubmittingPaperwork}
                onClick={closeModal}
                className="text-slate-400 hover:text-slate-700 text-xl font-bold cursor-pointer"
              >
                &times;
              </button>
            </div>

            {!testDrive && <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 mb-5 text-sm text-slate-700">
                <strong>
                  Rental Total: $
                  {(
                    Number(selectedCar.rent_price_per_day || 0) *
                    Number(paperworkForm.rentalDays || 0)
                  ).toLocaleString()}
                  {' '}({paperworkForm.rentalDays} days)
                </strong>
            </div>}

            {testDrive && requested ? (
              <div role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-900">
                <strong>Test drive requested</strong>
                <p>Preferred time: {new Date(driveDate).toLocaleString()}. Your request is awaiting confirmation.</p>
                {!ownerContact && <p>The listing has no working contact address. Your request was saved, but no email was sent.</p>}
                <button type="button" onClick={closeModal} className="mt-3 bg-emerald-700 text-white">Done</button>
              </div>
            ) : <form onSubmit={handlePaperworkSubmit} className="space-y-4">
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
                    value={testDrive ? profile.name : paperworkForm.fullName}
                    readOnly={testDrive}
                    onChange={(e) => setPaperworkForm({ ...paperworkForm, fullName: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {!testDrive && <div>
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
                  </div>}
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Email
                    </label>
                    <input
                      type="email"
                      required
                      value={profile.email}
                      readOnly
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Phone
                    </label>
                    <input
                      type="tel"
                      maxLength={30}
                      pattern="[0-9+\(\). \-]+"
                      required
                      value={paperworkForm.phone}
                      onChange={(e) => setPaperworkForm({ ...paperworkForm, phone: e.target.value })}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                {testDrive ? (
                  <label className="block text-sm text-slate-700">
                    Preferred date and time
                    <input type="datetime-local" required value={driveDate}
                      onChange={e => setDriveDate(e.target.value)} className={fieldStyle} />
                    <span className="block mt-2 text-xs text-slate-600">
                      Your name, email, phone number and preferred time will be shared with the car owner to arrange the test drive.
                    </span>
                  </label>
                ) : <>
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
                  {selectedCar.booked_dates?.length > 0 && (
                    <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                      <strong>Existing bookings</strong>
                      {selectedCar.booked_dates.map(({ start, end }) => (
                        <p key={start}>Pickup {start} · Return {end}</p>
                      ))}
                      <p>You can pick up the car on a return date.</p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                        Pickup Date
                      </label>
                      <input
                        type="date"
                        min={profile.today}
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
                    {dateConflict ? (
                      <p role="alert" className="col-span-2 text-sm text-red-700">
                        These dates overlap an existing booking. Change the pickup date or number of days.
                      </p>
                    ) : returnDate && <p className="col-span-2 text-sm text-slate-700">Return date: {returnDate}</p>}
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                        Payment Method
                      </label>
                      <select
                        disabled={isSubmittingPaperwork}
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
                <p className="text-xs text-slate-600">
                  Your name, account email, phone number and rental dates will be shared with the car owner to arrange pickup and return.
                </p>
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
                </>}
                <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={isSubmittingPaperwork}
                    onClick={closeModal}
                    className="px-4 py-2 text-sm text-slate-600 cursor-pointer">
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingPaperwork || Boolean(dateConflict)}
                    className="bg-blue-600 hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60 text-white text-sm font-medium px-5 py-2.5 rounded-lg cursor-pointer"
                  >
                    {isSubmittingPaperwork ? 'Submitting...' : testDrive ? 'Request test drive' : 'Submit Paperwork'}
                  </button>
                </div>
            </form>}
          </div>
        </div>
      )}
    </div>
  );
}
