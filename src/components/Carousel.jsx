import { useRef, useState } from "react"

const SWIPE_THRESHOLD = 40

function Carousel({
  items,
  renderItem,
  className = "",
  labels = {},
}) {
  const [index, setIndex] = useState(0)
  const touchStart = useRef(null)
  const total = items.length
  const activeIndex = total === 0 ? 0 : Math.min(index, total - 1)
  const prevLabel = labels.prev ?? "Élément précédent"
  const nextLabel = labels.next ?? "Élément suivant"
  const pageLabel = labels.page ?? ((i) => `Élément ${i + 1}`)

  if (total === 0) return null

  const goPrev = () =>
    setIndex((i) => {
      const current = Math.min(i, total - 1)
      return current === 0 ? total - 1 : current - 1
    })
  const goNext = () =>
    setIndex((i) => {
      const current = Math.min(i, total - 1)
      return current === total - 1 ? 0 : current + 1
    })

  const onTouchStart = (e) => {
    const touch = e.touches[0]
    touchStart.current = { x: touch.clientX, y: touch.clientY }
  }

  const onTouchEnd = (e) => {
    if (!touchStart.current || total <= 1) return

    const touch = e.changedTouches[0]
    const dx = touch.clientX - touchStart.current.x
    const dy = touch.clientY - touchStart.current.y
    touchStart.current = null

    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) <= Math.abs(dy)) return

    if (dx < 0) goNext()
    else goPrev()
  }

  return (
    <div className={`carousel ${className}`}>
      <div
        className="carousel-track"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {items.map((item, i) => (
          <div
            key={i}
            className="carousel-slide"
            data-active={i === activeIndex}
            aria-hidden={i !== activeIndex}
          >
            {renderItem(item, i)}
          </div>
        ))}
      </div>

      {total > 1 && (
        <>
          <button
            type="button"
            className="carousel-btn carousel-btn-prev"
            onClick={goPrev}
            aria-label={prevLabel}
          >
            ‹
          </button>
          <button
            type="button"
            className="carousel-btn carousel-btn-next"
            onClick={goNext}
            aria-label={nextLabel}
          >
            ›
          </button>
          <div className="carousel-dots">
            {items.map((_, i) => (
              <button
                key={i}
                type="button"
                className="carousel-dot"
                aria-label={pageLabel(i)}
                aria-current={i === activeIndex}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default Carousel
