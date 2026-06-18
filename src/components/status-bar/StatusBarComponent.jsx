import React from 'react'
import LanguageSelectorComponent from "./LanguageSelectorComponent";

const StatusBarComponent = () => (
  <div className="status-bar">
    <button
      type="button"
      className="status-bar__rejoin"
      title="Reload this page and rejoin the session as the same peer"
      onClick={() => window.location.reload()}
    >
      Rejoin
    </button>
    <LanguageSelectorComponent/>
  </div>
)

export default StatusBarComponent
