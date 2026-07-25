import VuMeter from '../components/VuMeter'

export default function Levels() {
  return (
    <div className="page">
      <section className="card">
        <h2>VU meters (Left / Right)</h2>
        <VuMeter />
      </section>
    </div>
  )
}
