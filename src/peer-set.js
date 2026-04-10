import EventEmitter from 'events'

class PeerSet extends EventEmitter {

    constructor() {
        super()
        this.peers = new Map()
    }

    add(peer) {
        this.peers.set(peer.id, peer)
    }

    remove(peerOrId, connection) {
        const peerId = typeof peerOrId === 'string' ? peerOrId : peerOrId.id
        const currentPeer = this.peers.get(peerId)

        if (!currentPeer) {
            return
        }

        if (connection && currentPeer.connection !== connection) {
            return
        }

        this.peers.delete(peerId)
    }

    get length() {
        return this.peers.size
    }

    forEach(callback) {
        this.peers.forEach((peer) => callback(peer))
    }
}

export default PeerSet
