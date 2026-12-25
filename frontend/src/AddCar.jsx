import { useEffect, useRef, useState } from 'react'
import './AddCar.css'

const types = [['sale', 'For sale'], ['rent', 'For rent'], ['both', 'Both']]
const fields = [
  ['make', 'Make', { placeholder: 'Toyota', maxLength: 100 }],
  ['model', 'Model', { placeholder: 'Corolla', maxLength: 100 }],
  ['year', 'Year', { type: 'number', min: 1886, max: new Date().getFullYear() + 1 }],
  ['color', 'Color', { placeholder: 'Silver', maxLength: 50 }],
  ['mileage', 'Mileage (km)', { type: 'number', min: 0, max: 2147483647 }],
]

export default function AddCar({ onListed }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="add-car" onClick={() => setOpen(true)}>
      <span aria-hidden="true">+</span> Add car
    </button>
    {open && <ListingForm onClose={() => setOpen(false)} onListed={onListed} />}
  </>
}

export function ListingActions({ car, onUpdated, onDeleted }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    if (!window.confirm(`Delete your ${car.year} ${car.make} ${car.model} listing (VIN ${car.vin})? This cannot be undone.`)) return
    setBusy(true)
    setError('')
    try {
      const response = await changeListing(car, 'DELETE')
      if (response.status !== 204) throw new Error('Could not delete this listing. Refresh and try again.')
      onDeleted(car.vin)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return <div className="listing-actions">
    <span>Your listing</span>
    <button disabled={busy} onClick={() => { setError(''); setEditing(true) }}>Edit</button>
    <button disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete'}</button>
    {error && <p role="alert">{error}</p>}
    {editing && <ListingForm car={car} onListed={onUpdated} onClose={() => setEditing(false)} />}
  </div>
}

async function changeListing(car, method, body) {
  const session = await fetch('/api/account/', { cache: 'no-store' })
  if (!session.ok) throw new Error('Could not check your account. Try again.')
  const { name, csrf } = await session.json()
  if (!name) throw new Error('Your session expired. Sign in again.')
  const path = car ? encodeURIComponent(car.vin) + '/' : ''
  const response = await fetch('/api/account/cars/' + path, {
    method, body, headers: { 'X-CSRFToken': csrf },
  })
  if (response.status === 403) throw new Error('Your session could not be verified. Sign in again.')
  if (response.status === 404 && car) throw new Error('This listing is no longer available to your account.')
  if (response.status === 409) throw new Error('This car has a transaction and cannot be changed.')
  return response
}

function ListingForm({ car, onClose, onListed }) {
  const dialog = useRef(null)
  const [type, setType] = useState(car?.listing_type || 'sale')
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const photo = preview || car?.image

  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function selectPhoto(event) {
    const input = event.target
    const file = input.files[0]
    setError('')
    if (file && file.size > 8 * 1024 * 1024) {
      input.value = ''
      setError('Choose a photo no larger than 8 MB.')
      setPreview('')
      return
    }
    setPreview(file ? URL.createObjectURL(file) : '')
  }

  async function publish(event) {
    event.preventDefault()
    if (busy) return
    const body = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      if (car && !preview) body.delete('image')
      const response = await changeListing(car, car ? 'PATCH' : 'POST', body)
      if (response.status === 404) {
        throw new Error('The server needs to restart to enable listings. Keep this form open and retry after the restart.')
      }
      if (response.status === 413) throw new Error('The upload is too large. Try a smaller photo.')
      if (response.status === 403) throw new Error('Your session could not be verified. Sign in again in another tab, then retry.')
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.vin) {
        const [field, detail] = Object.entries(result)[0] || []
        throw new Error(detail ? field.replaceAll('_', ' ') + ' — ' + String(detail)
          : 'Unable to publish. Check your connection and try again.')
      }
      dialog.current.close()
      onClose()
      onListed(result)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return <dialog className="listing" ref={dialog} aria-labelledby="listing-title"
    onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={publish}>
      <div className="listing-head">
        <h2 id="listing-title">{car ? 'Edit your listing' : 'Add your car'}</h2>
        <button type="button" disabled={busy} aria-label="Close" onClick={onClose}>×</button>
      </div>
      <fieldset disabled={busy}>
        <label className="listing-photo">
          {photo && <img src={photo} alt="Vehicle preview" />}
          <span>{photo ? 'Change photo' : '+ Upload a car photo'}<small>JPG, PNG or WebP · Up to 8 MB</small></span>
          <input type="file" name="image" accept="image/jpeg,image/png,image/webp" required={!car} onChange={selectPhoto} />
        </label>
        <div className="listing-grid">
          {fields.map(([key, title, options]) => <label key={key}>{title}
            <input name={key} defaultValue={car?.[key]} required {...options} />
          </label>)}
          <label>Condition<select name="condition" defaultValue={car?.condition}><option value="used">Used</option><option value="new">New</option></select></label>
          <label className="listing-wide">Vehicle identification number (VIN)
            <input name="vin" disabled={!!car} defaultValue={car?.vin} required pattern="[a-zA-Z0-9\-]+" maxLength={50} placeholder="Enter VIN" />
          </label>
        </div>
        <fieldset className="listing-types">
          <legend>How would you like to list it?</legend>
          {types.map(([value, label]) => <label key={value}>
            <input type="radio" name="listing_type" value={value} checked={type === value} onChange={() => setType(value)} />
            <span>{label}</span>
          </label>)}
        </fieldset>
        <div className="listing-grid">
          <label hidden={type === 'rent'}>Sale price ($)<input disabled={type === 'rent'} defaultValue={Number(car?.price) || ''} name="price" type="number" min="0.01" max="99999999.99" step="0.01" required /></label>
          <label hidden={type === 'sale'}>Daily rent ($)<input disabled={type === 'sale'} defaultValue={Number(car?.rent_price_per_day) || ''} name="rent_price_per_day" type="number" min="0.01" max="999999.99" step="0.01" required /></label>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Saving…' : car ? 'Save changes' : 'Publish listing'}</button>
    </form>
  </dialog>
}
