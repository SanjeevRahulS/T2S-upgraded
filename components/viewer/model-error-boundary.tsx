'use client'

import { Component, type ReactNode } from 'react'
import { Html } from '@react-three/drei'

interface Props {
  children: ReactNode
  onError?: (error: Error) => void
}

export class ModelErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    this.props.onError?.(error)
  }

  render() {
    if (this.state.error) {
      return (
        <Html center>
          <p role="alert" className="w-64 text-center text-sm text-destructive">
            The model could not be loaded. Check that the GLB URL is reachable and CORS is enabled.
          </p>
        </Html>
      )
    }
    return this.props.children
  }
}
