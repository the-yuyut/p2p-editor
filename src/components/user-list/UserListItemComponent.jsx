import React from 'react'
import PropTypes from "prop-types";
import {
  cursorColorForPeerId,
  displayNameForUser,
  shortPeerId
} from '../../cursor-identity'

const UserListItemComponent = ({user, isCurrentUser}) => (
  <li className="user-list-item">
    <span
      className="user-list-item__color"
      style={{ backgroundColor: cursorColorForPeerId(user.id) }}
    />
    <span className="user-list-item__details">
      <span className="user-list-item__name">
        {displayNameForUser(user.displayName)}
        {isCurrentUser ? ' (you)' : ''}
      </span>
      <span className="user-list-item__meta">
        Cursor ID: {shortPeerId(user.id)}
      </span>
    </span>
  </li>
)

UserListItemComponent.propTypes = {
  isCurrentUser: PropTypes.bool,
  user: PropTypes.shape({
    id: PropTypes.string,
    displayName: PropTypes.string
  })
}

export default UserListItemComponent
