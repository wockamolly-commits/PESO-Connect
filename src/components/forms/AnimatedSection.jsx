import { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

function AnimatedSection({ show, children }) {
  const [isAnimating, setIsAnimating] = useState(false)
  const reduceMotion = useReducedMotion()

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, height: 0, y: reduceMotion ? 0 : -6 }}
          animate={{ opacity: 1, height: 'auto', y: 0 }}
          exit={{ opacity: 0, height: 0, y: reduceMotion ? 0 : -6 }}
          transition={{ duration: reduceMotion ? 0.12 : 0.22, ease: [0.25, 1, 0.5, 1] }}
          style={{ overflow: isAnimating ? 'hidden' : 'visible' }}
          onAnimationStart={() => setIsAnimating(true)}
          onAnimationComplete={() => setIsAnimating(false)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export { AnimatedSection }
