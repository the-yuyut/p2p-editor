import React from 'react'
import PropTypes from 'prop-types'
import PageComponent from './PageComponent'
import JoinSessionComponent from './JoinSessionComponent';
import StartNewSessionComponent from './StartNewSessionComponent';

const HomePageComponent = ({availableSessions, isFollower, sessionId, onStartSession}) => (
  <PageComponent>
    <div className="home-page">
      <h1 className="home-page__title">P2P Editor</h1>
      {isFollower ?
          <JoinSessionComponent sessionId={sessionId} onJoinSession={onStartSession} /> :
          <StartNewSessionComponent onStartSession={onStartSession} />
      }
      {!isFollower && availableSessions.length > 0 &&
        <div className="available-sessions">
          <h2 className="available-sessions__title">Active sessions</h2>
          <ul className="available-sessions__list">
            {availableSessions.map((session) => (
              <li className="available-sessions__item" key={session.sessionId}>
                <a className="available-sessions__link" href={`/${session.sessionId}`}>
                  <span className="available-sessions__name">{session.displayName}</span>
                  <span className="available-sessions__id">{session.sessionId}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      }
    </div>
  </PageComponent>
)

HomePageComponent.propTypes = {
    availableSessions: PropTypes.arrayOf(PropTypes.shape({
      displayName: PropTypes.string.isRequired,
      sessionId: PropTypes.string.isRequired
    })).isRequired,
    sessionId: PropTypes.string,
    isFollower: PropTypes.bool,
    onStartSession: PropTypes.func.isRequired
}

export default HomePageComponent
