import { useEffect, useState } from 'react'
import { AccountMenu } from './Account.jsx'
import { ListingActions } from './AddCar.jsx'
import TestDriveSchedule from './TestDriveSchedule.jsx'
import './MyCars.css'

const statuses = { all: 'All cars', available: 'Available', rented: 'Rented', sold: 'Sold' }
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 })
const calendar = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

function ownerStatus(car) {
  return car.status === 'available' && car.rental_history?.some(row => row.status === 'Current')
    ? 'rented' : car.status
}

function RentalHistory({ rows = [] }) {
  if (!rows.length) return <p className="no-rentals">No rentals yet</p>
  return <details className="rental-history" open>
    <summary>Rental history ({rows.length})</summary>
    <ul>
      {rows.map(row => <li key={row.pickup}>
        <strong><small>Renter</small>{row.renter}</strong>
        <time dateTime={row.pickup}><small>Pickup</small>{calendar.format(new Date(row.pickup))}</time>
        <time dateTime={row.return_date}><small>Return</small>{calendar.format(new Date(row.return_date))}</time>
        <span data-state={row.status}>{row.status}</span>
      </li>)}
    </ul>
  </details>
}

function TestDriveHistory({ rows = [] }) {
  if (!rows.length) return <p className="no-rentals">No test drive requests yet</p>
  return <details className="rental-history" open>
    <summary>Test drive requests ({rows.length})</summary>
    <ul>
      {rows.map(({ requester, requested_time: timestamp, status }) => {
        // Keep the driver's chosen date and clock time even when the owner is abroad.
        const day = timestamp.slice(0, 10)
        const hours = Number(timestamp.slice(11, 13))
        const minutes = timestamp.slice(14, 16)
        const offset = timestamp.slice(-6)
        return <li key={timestamp}>
          <strong><small>Requested by</small>{requester}</strong>
          <time dateTime={day}><small>Preferred date</small>{calendar.format(new Date(day))}</time>
          <time dateTime={timestamp}>
            <small>Time (UTC{offset === '+00:00' ? '' : offset})</small>
            {hours % 12 || 12}:{minutes} {hours < 12 ? 'AM' : 'PM'}
          </time>
          <span data-state={status}>{status}</span>
        </li>
      })}
    </ul>
  </details>
}

export default function MyCars() {
  const [cars, setCars] = useState(null)
  const [filter, setFilter] = useState('all')
  const [error, setError] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    document.title = 'My Cars | AutoDrive'
    const controller = new AbortController()
    const refreshOnRestore = event => { if (event.persisted) window.location.reload() }
    window.addEventListener('pageshow', refreshOnRestore)
    fetch('/api/account/cars/', { cache: 'no-store', signal: controller.signal })
      .then(response => {
        if ([401, 403].includes(response.status)) {
          window.location.replace('/login?next=my-cars')
          return null
        }
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then(list => {
        if (list) setCars(current => current ? [...current, ...list.filter(car => !current.some(c => c.vin === car.vin))] : list)
      })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => {
      controller.abort()
      window.removeEventListener('pageshow', refreshOnRestore)
    }
  }, [])

  function save(car) {
    setCars(previous => [car, ...(previous || []).filter(item => item.vin !== car.vin)])
    setFilter('all')
    setNotice('Listing published.')
  }

  const visible = cars?.filter(car => filter === 'all' || ownerStatus(car) === filter)
  return <div className="my-cars">
    <header>
      <a href="/">← Back to AutoDrive</a>
      <AccountMenu myCars onListed={save} onSignedOut={() => window.location.replace('/')} />
    </header>
    <main>
      <h1>My Cars</h1>
      {error && <p role="alert">Could not load your cars. <a href="/my-cars">Try again</a></p>}
      {!cars && !error && <p role="status">Loading your cars…</p>}
      {cars && <>
        <nav aria-label="Filter cars by status" className="my-filters">
          {Object.entries(statuses).map(([key, label]) => (
            <button key={key} aria-pressed={key === filter} onClick={() => { setFilter(key); setNotice('') }}>
              {label} <span>{key === 'all' ? cars.length : cars.filter(car => ownerStatus(car) === key).length}</span>
            </button>
          ))}
        </nav>
        {notice && <p className="my-notice" role="status">{notice}</p>}
        <details className="mb-5">
          <summary className="cursor-pointer font-semibold text-blue-700">Test drive schedule</summary>
          <TestDriveSchedule />
        </details>
        {!visible.length && <div className="my-empty">
          <h2>{cars.length ? 'No ' + statuses[filter].toLowerCase() + ' cars' : 'No cars listed yet'}</h2>
          {cars.length ? <button onClick={() => setFilter('all')}>Show all cars</button>
            : <p>Use <strong>+ Add car</strong> to publish your first listing.</p>}
        </div>}
        {visible.map(car => (
          <article className="my-vehicle" key={car.vin}>
            {car.image && <img src={car.image} alt={car.make + ' ' + car.model} />}
            <div className="my-details">
              <span data-status={ownerStatus(car)}>{statuses[ownerStatus(car)]}</span>
              <h2>{car.year} {car.make} {car.model}</h2>
              <p>{car.color} · {Number(car.mileage).toLocaleString()} km · VIN {car.vin}</p>
              <div className="my-prices">
                {car.listing_type !== 'rent' && <strong>{money.format(car.price)} for sale</strong>}
                {car.listing_type !== 'sale' && <strong>{money.format(car.rent_price_per_day)} / day</strong>}
              </div>
            </div>
            {car.can_manage ? <ListingActions car={car}
              onUpdated={updated => {
                setCars(items => items.map(item => item.vin === updated.vin ? updated : item))
                setNotice('Changes saved.')
              }}
              onDeleted={vin => {
                setCars(items => items.filter(item => item.vin !== vin))
                setNotice('Listing deleted.')
              }}
            /> : <p className="my-locked">Read-only to preserve the transaction record.</p>}
            {(car.listing_type !== 'sale' || car.rental_history?.length > 0) &&
              <RentalHistory rows={car.rental_history} />}
            {(car.listing_type !== 'rent' || car.test_drives?.length > 0) &&
              <TestDriveHistory rows={car.test_drives} />}
          </article>
        ))}
      </>}
    </main>
  </div>
}
