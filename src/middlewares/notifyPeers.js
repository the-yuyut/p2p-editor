export default (peers, userId, isFollower) => {
  return () => next => action => {
    const result = next(action)

    if (action.type === 'SET_DISPLAY_NAME' && action.userId === userId) {
      peers.forEach((peer) => peer.send(action))
    }

    if (action.type === 'SELECT_EDITOR_LANGUAGE' && !isFollower) {
      peers.forEach((peer) => peer.send(action))
    }

    return result
  }
}
