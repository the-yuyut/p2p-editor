class Peer {
    constructor(id, connection) {
        this.id = id
        this.connection = connection
    }

    subscribe(fn) {
        if (!this.connection) {
            return
        }

        this.connection.on('data', (data) => {
            const serializedData = typeof data === 'string' ? data : new TextDecoder().decode(data)
            fn(JSON.parse(serializedData))
        })
    }

    send(data) {
        if (!this.connection || this.connection.destroyed) {
            return
        }

        this.connection.send(JSON.stringify(data))
    }
}

export default Peer
